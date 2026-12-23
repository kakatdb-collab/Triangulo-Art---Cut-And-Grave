import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Cpu,
  FileCode2,
  FolderArchive,
  Layers,
  LayoutGrid,
  Loader2,
  Ruler,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  AiChangeProposal,
  AiImportAnalysisResult,
  CadPanel,
  MachineProfile,
  MaterialPreset,
  ProjectReferenceContext,
} from '../types/cad';
import {
  autoReassemblePanels3D,
  ReassemblyMode,
  ReassemblyReport,
} from '../engine/projectReassembler';
import {
  importExternalProjectFile,
  MARKET_FORMATS_INFO,
  scalePanelsUniformly,
  SUPPORTED_IMPORT_ACCEPT,
  UniversalImportResult,
} from '../engine/universalImporter';
import {
  applySelectedImportProposals,
  buildImportChangeProposals,
  buildImportGeometricSummary,
  EMPTY_PROJECT_REFERENCE_CONTEXT,
  parseDataUrl,
  renderNumberedBlueprintPng,
} from '../engine/hybridImportAiEngine';
import { ProjectReferenceBriefCard } from './ProjectReferenceBriefCard';
import { AiProposalsPreviewList } from './AiProposalsPreviewList';

export interface ExternalImportCommitPayload {
  result: UniversalImportResult;
  panels: CadPanel[];
  projectName: string;
  reassemblyMode: ReassemblyMode;
  reassemblyReport: ReassemblyReport;
  applyDetectedThicknessMm: number | null;
  autoNest2D: boolean;
  targetViewport: '2d' | '3d';
  referenceContext?: ProjectReferenceContext;
  appliedCamParams?: {
    kerfMm?: number;
    cutSpeedMmMin?: number;
    cutPowerPct?: number;
    cutPasses?: number;
  } | null;
}

interface ExternalImportModalProps {
  open: boolean;
  currentThicknessMm: number;
  material?: MaterialPreset;
  machine?: MachineProfile;
  onClose: () => void;
  onCommitImport: (payload: ExternalImportCommitPayload) => void;
  onOpenMeshSlicer?: () => void;
}

const SCALE_PRESETS: Array<{ label: string; factor: number }> = [
  { label: '1:1 (mm)', factor: 1 },
  { label: 'cm → mm (×10)', factor: 10 },
  { label: 'pol → mm (×25.4)', factor: 25.4 },
  { label: '72→96 DPI', factor: 96 / 72 },
  { label: '96→72 DPI', factor: 72 / 96 },
];

const REASSEMBLY_OPTIONS: Array<{ id: ReassemblyMode; label: string; desc: string }> = [
  { id: 'auto', label: 'Auto 3D', desc: 'Detecta caixa, encaixe ou camadas' },
  { id: 'box', label: 'Caixa / Estrutura', desc: 'Base, paredes, tampa e divisórias' },
  { id: 'slotted', label: 'Encaixe Cruzado', desc: 'Peças verticais entrecruzadas' },
  { id: 'stacked', label: 'Camadas / Relevo', desc: 'Empilha peças em camadas 3D' },
  { id: 'flat', label: 'Planificado', desc: 'Mantém peças deitadas na mesa' },
];

const MiniPieceSvg: React.FC<{ panel: CadPanel }> = ({ panel }) => {
  const pad = Math.max(panel.widthMm, panel.heightMm) * 0.06;
  const vw = Math.max(1, panel.widthMm + pad * 2);
  const vh = Math.max(1, panel.heightMm + pad * 2);
  return (
    <svg
      viewBox={`${-pad} ${-pad} ${vw} ${vh}`}
      className="w-full h-14 block"
      preserveAspectRatio="xMidYMid meet"
    >
      {panel.paths.map((path) => {
        if (path.points.length < 2 || path.ignored) return null;
        const d =
          path.points.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`).join(' ') +
          (path.closed ? ' Z' : '');
        const stroke =
          path.role === 'cut'
            ? path.isHole
              ? '#fda4af'
              : '#fb7185'
            : path.role === 'engrave'
              ? '#38bdf8'
              : '#34d399';
        return (
          <path
            key={path.id}
            d={d}
            fill="none"
            stroke={stroke}
            strokeWidth={Math.max(0.6, Math.max(vw, vh) * 0.014)}
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
    </svg>
  );
};

export const ExternalImportModal: React.FC<ExternalImportModalProps> = ({
  open,
  currentThicknessMm,
  material,
  machine,
  onClose,
  onCommitImport,
  onOpenMeshSlicer,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<UniversalImportResult | null>(null);

  const [projectName, setProjectName] = useState('');
  const [scaleFactor, setScaleFactor] = useState(1);
  const [customScalePct, setCustomScalePct] = useState('100');
  const [reassemblyMode, setReassemblyMode] = useState<ReassemblyMode>('auto');
  const [applyThickness, setApplyThickness] = useState(true);
  const [autoNest2D, setAutoNest2D] = useState(true);

  // Hybrid AI + Reference Context state
  const [referenceContext, setReferenceContext] = useState<ProjectReferenceContext>(
    EMPTY_PROJECT_REFERENCE_CONTEXT
  );
  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<AiImportAnalysisResult | null>(null);
  const [aiProposals, setAiProposals] = useState<AiChangeProposal[]>([]);
  const [aiModifiedPanels, setAiModifiedPanels] = useState<CadPanel[] | null>(null);
  const [aiAppliedThicknessMm, setAiAppliedThicknessMm] = useState<number | null>(null);
  const [aiAppliedCamParams, setAiAppliedCamParams] =
    useState<ExternalImportCommitPayload['appliedCamParams']>(null);
  const [aiAppliedLog, setAiAppliedLog] = useState<string[]>([]);

  // Always clear stale modal state when closing so re-opening for a new project version starts clean
  useEffect(() => {
    if (!open) {
      setParsed(null);
      setProjectName('');
      setError(null);
      setLoading(false);
      setDragging(false);
      setScaleFactor(1);
      setCustomScalePct('100');
      setReassemblyMode('auto');
      setApplyThickness(true);
      setAutoNest2D(true);
      setReferenceContext(EMPTY_PROJECT_REFERENCE_CONTEXT);
      setAiError(null);
      setAiAnalysis(null);
      setAiProposals([]);
      setAiModifiedPanels(null);
      setAiAppliedThicknessMm(null);
      setAiAppliedCamParams(null);
      setAiAppliedLog([]);
    }
  }, [open]);

  const previewData = useMemo(() => {
    if (!parsed) return null;

    // Use AI-adjusted panels if the user applied 1-click proposals; otherwise use base scaled panels
    const workingPanels = aiModifiedPanels
      ? aiModifiedPanels
      : scalePanelsUniformly(parsed.panels, scaleFactor);

    const effectiveThickness =
      aiAppliedThicknessMm ??
      referenceContext.caliperThicknessMm ??
      (applyThickness && parsed.detectedThicknessMm ? parsed.detectedThicknessMm : currentThicknessMm);

    const { panels: assembled, report } =
      parsed.preserveExisting3D && reassemblyMode === 'auto' && !aiModifiedPanels
        ? {
            panels: workingPanels,
            report: {
              modeUsed: 'box' as const,
              detectedThicknessMm: parsed.detectedThicknessMm,
              matchedPairs: Math.floor(workingPanels.length / 2),
              pieceCount: workingPanels.length,
              summary: `Orientação 3D original preservada (${workingPanels.length} peça(s)).`,
            },
          }
        : autoReassemblePanels3D(workingPanels, effectiveThickness, reassemblyMode);

    let maxW = 0;
    let maxH = 0;
    let cutCount = 0;
    let engraveCount = 0;
    let scoreCount = 0;
    for (const p of assembled) {
      if (p.widthMm > maxW) maxW = p.widthMm;
      if (p.heightMm > maxH) maxH = p.heightMm;
      for (const path of p.paths) {
        if (path.role === 'cut') cutCount++;
        else if (path.role === 'engrave') engraveCount++;
        else scoreCount++;
      }
    }

    return {
      panels: assembled,
      report,
      maxW,
      maxH,
      cutCount,
      engraveCount,
      scoreCount,
      effectiveThickness,
    };
  }, [
    parsed,
    aiModifiedPanels,
    scaleFactor,
    aiAppliedThicknessMm,
    referenceContext.caliperThicknessMm,
    applyThickness,
    currentThicknessMm,
    reassemblyMode,
  ]);

  if (!open) return null;

  const clearAiState = () => {
    setAiError(null);
    setAiAnalysis(null);
    setAiProposals([]);
    setAiModifiedPanels(null);
    setAiAppliedThicknessMm(null);
    setAiAppliedCamParams(null);
    setAiAppliedLog([]);
  };

  const handleFile = async (file: File) => {
    setLoading(true);
    setError(null);
    clearAiState();
    try {
      const result = await importExternalProjectFile(file);
      setParsed(result);
      setProjectName(result.name);
      setScaleFactor(1);
      setCustomScalePct('100');
      setReassemblyMode('auto');
      setApplyThickness(Boolean(result.detectedThicknessMm));
      setAutoNest2D(result.panels.length > 1);
      setReferenceContext({
        ...EMPTY_PROJECT_REFERENCE_CONTEXT,
        caliperThicknessMm: result.detectedThicknessMm ?? null,
      });
    } catch (err) {
      setParsed(null);
      setError(err instanceof Error ? err.message : 'Erro ao ler o arquivo selecionado.');
    } finally {
      setLoading(false);
    }
  };

  const handleRunAiAnalysis = async () => {
    if (!parsed || !previewData) return;
    setAiAnalyzing(true);
    setAiError(null);
    try {
      const blueprintBase64 = renderNumberedBlueprintPng(previewData.panels) ?? undefined;
      const parsedPhoto = parseDataUrl(referenceContext.referencePhotoDataUrl);
      const panelsSummary = buildImportGeometricSummary(previewData.panels, {
        projectName: projectName.trim() || parsed.name,
        formatLabel: parsed.formatLabel,
        detectedThicknessMm: parsed.detectedThicknessMm,
        material,
        machine,
      });

      const resp = await fetch('/api/ai/analyze-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          panelsSummary,
          referenceContext: {
            description: referenceContext.description,
            caliperThicknessMm: referenceContext.caliperThicknessMm,
            targetWidthMm: referenceContext.targetWidthMm,
            targetDepthMm: referenceContext.targetDepthMm,
            targetHeightMm: referenceContext.targetHeightMm,
            mechanicalNotes: referenceContext.mechanicalNotes,
          },
          blueprintImageBase64: blueprintBase64,
          referencePhotoBase64: parsedPhoto?.base64,
          referencePhotoMimeType: parsedPhoto?.mimeType,
        }),
      });

      const rawText = await resp.text();
      let data: Record<string, unknown> = {};
      try {
        data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
      } catch {
        data = {};
      }
      if (resp.status === 429) {
        throw new Error(
          'Muitas requisições simultâneas no servidor (limite temporário). Aguarde 10 segundos e clique em tentar novamente.'
        );
      }
      if (!resp.ok) {
        throw new Error(
          (typeof data.error === 'string' && data.error) ||
            'Erro ao executar análise IA do projeto importado.'
        );
      }

      const analysis = data as unknown as AiImportAnalysisResult;
      setAiAnalysis(analysis);
      const proposals = buildImportChangeProposals(analysis, {
        panels: previewData.panels,
        currentScaleFactor: scaleFactor,
        currentReassemblyMode: reassemblyMode,
        detectedThicknessMm: parsed.detectedThicknessMm,
        referenceContext,
        material,
      });
      setAiProposals(proposals);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Falha na análise IA.');
    } finally {
      setAiAnalyzing(false);
    }
  };

  const handleToggleProposal = (id: string) => {
    setAiProposals((prev) =>
      prev.map((p) => (p.id === id ? { ...p, selected: !p.selected } : p))
    );
  };

  const handleApplySelectedProposals = () => {
    if (!parsed) return;
    const basePanels = scalePanelsUniformly(parsed.panels, scaleFactor);
    const applied = applySelectedImportProposals(
      basePanels,
      aiProposals,
      parsed.detectedThicknessMm
    );

    setAiModifiedPanels(applied.panels);
    if (applied.scaleMultiplierApplied !== 1) {
      const nextScale = scaleFactor * applied.scaleMultiplierApplied;
      setCustomScalePct(String(Math.round(nextScale * 100)));
    }
    if (applied.recommendedReassemblyMode) {
      setReassemblyMode(applied.recommendedReassemblyMode);
    }
    if (applied.appliedThicknessMm) {
      setAiAppliedThicknessMm(applied.appliedThicknessMm);
      setApplyThickness(true);
    }
    setAiAppliedCamParams(applied.camParams);
    setAiAppliedLog(applied.appliedLog);
  };

  const handleResetAiAdjustments = () => {
    setAiModifiedPanels(null);
    setAiAppliedThicknessMm(null);
    setAiAppliedCamParams(null);
    setAiAppliedLog([]);
    setCustomScalePct(String(Math.round(scaleFactor * 100)));
  };

  const handleCommit = (targetViewport: '2d' | '3d') => {
    if (!parsed || !previewData) return;
    const thicknessToApply =
      aiAppliedThicknessMm ??
      referenceContext.caliperThicknessMm ??
      (applyThickness && parsed.detectedThicknessMm ? parsed.detectedThicknessMm : null);

    onCommitImport({
      result: parsed,
      panels: previewData.panels,
      projectName: projectName.trim() || parsed.name,
      reassemblyMode,
      reassemblyReport: previewData.report,
      applyDetectedThicknessMm: thicknessToApply,
      autoNest2D,
      targetViewport,
      referenceContext,
      appliedCamParams: aiAppliedCamParams,
    });
    setParsed(null);
    setError(null);
    clearAiState();
    onClose();
  };

  const resetSelection = () => {
    setParsed(null);
    setError(null);
    clearAiState();
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      style={{ backgroundColor: 'rgba(2, 6, 23, 0.8)' }}
      onClick={onClose}
    >
      <div
        className={`w-full ${parsed ? 'max-w-5xl' : 'max-w-3xl'} max-h-[92vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden`}
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-3.5 border-b"
          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-[var(--accent-soft)] text-[var(--accent)] shrink-0">
              <FolderArchive className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold truncate">
                Importar, Analisar com IA e Remontar Projeto
              </h2>
              <p className="text-[11px] text-muted truncate">
                Motor geométrico exato + revisão visual IA com foto do projeto pronto, paquímetro e prévia 1 clique
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted hover:text-[var(--text-primary)]"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept={SUPPORTED_IMPORT_ACCEPT}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
            }}
          />

          {!parsed ? (
            <>
              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleFile(f);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`rounded-xl border-2 border-dashed p-7 text-center cursor-pointer transition-colors ${
                  dragging
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border-hairline)] hover:border-[var(--accent)]'
                }`}
                style={{ backgroundColor: dragging ? undefined : 'var(--bg-surface)' }}
              >
                {loading ? (
                  <div className="flex flex-col items-center gap-2 py-2">
                    <Loader2 className="w-7 h-7 animate-spin text-[var(--accent)]" />
                    <span className="text-xs font-medium">Analisando vetores, peças e encaixes...</span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <Upload className="w-7 h-7 text-[var(--accent)]" />
                    <div className="text-sm font-medium">
                      Arraste um projeto aqui ou clique para escolher o arquivo
                    </div>
                    <div className="text-[11px] text-muted max-w-lg">
                      Depois de carregar o arquivo, você poderá anexar a foto do projeto pronto e a espessura real
                      no paquímetro para a IA revisar escala, encaixes, camadas e montagem 3D.
                    </div>
                  </div>
                )}
              </div>

              {error && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* Supported Market Formats Matrix */}
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-2">
                  Formatos do Mercado Suportados
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {MARKET_FORMATS_INFO.map((fmt) => (
                    <div
                      key={fmt.ext}
                      className="rounded-lg border px-3 py-2 text-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-hairline)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-[var(--text-primary)]">{fmt.label}</span>
                        <span className="font-mono text-[10px] text-[var(--accent)]">{fmt.ext}</span>
                      </div>
                      <div className="text-[10px] text-muted mt-0.5 truncate" title={fmt.apps}>
                        {fmt.apps}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            previewData && (
              <div className="space-y-4">
                {/* Summary Banner */}
                <div
                  className="rounded-xl border p-3 flex flex-wrap items-center justify-between gap-3"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap text-xs">
                        <span className="font-semibold">{parsed.formatLabel}</span>
                        <span className="text-subtle">·</span>
                        <span className="font-mono tabular-nums text-[var(--accent)]">
                          {previewData.panels.length} peça(s)
                        </span>
                        <span className="text-subtle">·</span>
                        <span className="font-mono tabular-nums text-muted">
                          Maior: {Math.round(previewData.maxW)} × {Math.round(previewData.maxH)} mm
                        </span>
                      </div>
                      <p className="text-[11px] text-muted mt-0.5">{parsed.summary}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={resetSelection}
                    className="px-2.5 py-1 rounded-md border text-[11px] text-muted hover:text-[var(--text-primary)]"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    Trocar Arquivo
                  </button>
                </div>

                {parsed.warnings.length > 0 && (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 space-y-1">
                    {parsed.warnings.map((w, i) => (
                      <div key={i} className="flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Main 2-Column Hybrid Workbench */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  {/* Left Column: Deterministic Geometry, Numbered Pieces, Scale & 3D Mode */}
                  <div className="lg:col-span-6 space-y-3.5">
                    {/* Project Name + Path Role Breakdown */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="block space-y-1">
                        <span className="text-[11px] text-muted font-medium">Nome do Projeto</span>
                        <input
                          type="text"
                          value={projectName}
                          onChange={(e) => setProjectName(e.target.value)}
                          className="w-full rounded-lg border px-2.5 py-1.5 text-xs bg-transparent"
                          style={{ borderColor: 'var(--border-hairline)' }}
                        />
                      </label>
                      <div
                        className="rounded-lg border px-3 py-2 flex flex-col justify-center text-xs"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-hairline)',
                        }}
                      >
                        <div className="text-[10px] text-muted uppercase">Camadas no Arquivo</div>
                        <div className="font-mono tabular-nums text-[11px] mt-0.5">
                          <span className="text-rose-400">{previewData.cutCount} corte</span>
                          <span className="text-subtle"> · </span>
                          <span className="text-sky-400">{previewData.engraveCount} grav.</span>
                          <span className="text-subtle"> · </span>
                          <span className="text-emerald-400">{previewData.scoreCount} risco</span>
                        </div>
                      </div>
                    </div>

                    {/* Numbered Piece Map Preview (P1..Pn) */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-muted">
                        <span className="font-semibold uppercase tracking-wider flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5" />
                          Mapa Numerado das Peças ({previewData.panels.length})
                        </span>
                        <span className="font-mono text-[10px]">
                          <span className="text-rose-400">■ Corte</span> ·{' '}
                          <span className="text-sky-400">■ Grav.</span> ·{' '}
                          <span className="text-emerald-400">■ Risco</span>
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
                        {previewData.panels.slice(0, 24).map((p, idx) => (
                          <div
                            key={p.id}
                            className="rounded-lg border p-2 space-y-1"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-hairline)',
                            }}
                          >
                            <MiniPieceSvg panel={p} />
                            <div className="flex items-center justify-between gap-1 text-[10.5px]">
                              <span className="truncate font-medium" title={p.label}>
                                <span className="font-mono text-[var(--accent)] mr-1">P{idx + 1}</span>
                                {p.label}
                              </span>
                            </div>
                            <div className="font-mono tabular-nums text-[10px] text-muted">
                              {Math.round(p.widthMm)} × {Math.round(p.heightMm)} mm
                            </div>
                          </div>
                        ))}
                        {previewData.panels.length > 24 && (
                          <div className="rounded-lg border p-2 text-[11px] text-muted flex items-center justify-center">
                            +{previewData.panels.length - 24} peça(s)...
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Scale & Unit Correction */}
                    <div
                      className="rounded-xl border p-3 space-y-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-hairline)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-medium">
                          <Ruler className="w-3.5 h-3.5 text-[var(--accent)]" />
                          <span>Escala / Unidade</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px]">
                          <span className="text-muted">Escala %:</span>
                          <input
                            type="number"
                            min={1}
                            max={2000}
                            step={5}
                            value={customScalePct}
                            onChange={(e) => {
                              setCustomScalePct(e.target.value);
                              const n = parseFloat(e.target.value);
                              if (Number.isFinite(n) && n > 0) {
                                setAiModifiedPanels(null);
                                setScaleFactor(n / 100);
                              }
                            }}
                            className="w-16 rounded border px-1.5 py-0.5 text-right font-mono tabular-nums text-xs bg-transparent"
                            style={{ borderColor: 'var(--border-hairline)' }}
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {SCALE_PRESETS.map((preset) => {
                          const active = !aiModifiedPanels && Math.abs(scaleFactor - preset.factor) < 0.005;
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => {
                                setAiModifiedPanels(null);
                                setScaleFactor(preset.factor);
                                setCustomScalePct(String(Math.round(preset.factor * 100)));
                              }}
                              className={`px-2 py-1 rounded-md border text-[11px] transition-colors ${
                                active
                                  ? 'btn-accent border-transparent font-medium'
                                  : 'text-muted hover:text-[var(--text-primary)]'
                              }`}
                              style={active ? undefined : { borderColor: 'var(--border-hairline)' }}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 3D Reassembly Mode Selector */}
                    <div
                      className="rounded-xl border p-3 space-y-2.5"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-hairline)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 text-xs font-medium">
                          <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                          <span>Remontagem 3D</span>
                        </div>
                        <span className="text-[10.5px] text-emerald-400">{previewData.report.summary}</span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                        {REASSEMBLY_OPTIONS.map((opt) => {
                          const active = reassemblyMode === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setReassemblyMode(opt.id)}
                              className={`p-2 rounded-lg border text-left transition-colors ${
                                active
                                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                                  : 'hover:border-[var(--accent)]/60'
                              }`}
                              style={active ? undefined : { borderColor: 'var(--border-hairline)' }}
                            >
                              <div className="text-[11px] font-semibold">{opt.label}</div>
                              <div className="text-[10px] text-muted leading-tight mt-0.5">{opt.desc}</div>
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex flex-col gap-1.5 pt-1 text-[11px]">
                        {(parsed.detectedThicknessMm || referenceContext.caliperThicknessMm) && (
                          <label className="flex items-center gap-2 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={applyThickness}
                              onChange={(e) => setApplyThickness(e.target.checked)}
                              className="accent-[var(--accent)]"
                            />
                            <span>
                              Usar espessura no projeto:{' '}
                              <strong className="font-mono tabular-nums text-[var(--accent)]">
                                {previewData.effectiveThickness.toFixed(2)} mm
                              </strong>
                            </span>
                          </label>
                        )}

                        <label className="flex items-center gap-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={autoNest2D}
                            onChange={(e) => setAutoNest2D(e.target.checked)}
                            className="accent-[var(--accent)]"
                          />
                          <span>Reorganizar peças automaticamente na chapa 2D (Nesting)</span>
                        </label>
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Reference Briefing + Multimodal AI Analysis + 1-Click Preview */}
                  <div className="lg:col-span-6 space-y-3.5">
                    <ProjectReferenceBriefCard
                      value={referenceContext}
                      onChange={setReferenceContext}
                      detectedThicknessMm={parsed.detectedThicknessMm}
                      currentMaterialThicknessMm={currentThicknessMm}
                    />

                    <button
                      type="button"
                      disabled={aiAnalyzing}
                      onClick={() => void handleRunAiAnalysis()}
                      className="w-full py-2.5 px-4 rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] hover:brightness-110 text-[var(--accent)] font-semibold text-xs flex items-center justify-center gap-2 disabled:opacity-55 transition-all"
                    >
                      {aiAnalyzing ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Cpu className="w-4 h-4" />
                      )}
                      {aiAnalyzing
                        ? 'Comparando mapa 2D com foto e ficha técnica na IA...'
                        : 'Analisar com IA (Foto + Peças + Paquímetro)'}
                    </button>

                    {aiError && (
                      <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-300 flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{aiError}</span>
                      </div>
                    )}

                    {aiAnalysis && (
                      <div className="space-y-3">
                        {/* AI Executive Summary & Photo Checks */}
                        <div
                          className="rounded-xl border p-3.5 space-y-2.5"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-hairline)',
                          }}
                        >
                          <div className="text-xs font-semibold text-[var(--text-primary)]">
                            Diagnóstico IA da Importação
                          </div>
                          <p className="text-[11.5px] text-muted leading-relaxed">
                            {aiAnalysis.projectSummary}
                          </p>

                          {aiAnalysis.photoComparisonChecks.length > 0 && (
                            <div
                              className="pt-2 border-t space-y-1.5"
                              style={{ borderColor: 'var(--border-hairline)' }}
                            >
                              <div className="text-[11px] font-medium text-[var(--text-primary)]">
                                Conferência Peças × Foto de Referência
                              </div>
                              {aiAnalysis.photoComparisonChecks.map((chk, idx) => (
                                <div key={idx} className="flex items-start gap-2 text-[11px]">
                                  <span
                                    className={`font-mono font-semibold shrink-0 mt-0.5 ${
                                      chk.status === 'ok'
                                        ? 'text-emerald-400'
                                        : chk.status === 'missing_part' || chk.status === 'fit_mismatch'
                                          ? 'text-rose-400'
                                          : 'text-amber-300'
                                    }`}
                                  >
                                    {chk.status === 'ok' ? '✓' : chk.status === 'missing_part' ? '✕' : '!'}
                                  </span>
                                  <div className="min-w-0">
                                    <span className="font-medium text-[var(--text-primary)]">
                                      {chk.title}
                                    </span>
                                    {chk.panelLabel && (
                                      <span className="ml-1 font-mono text-[10px] text-[var(--accent)]">
                                        [{chk.panelLabel}]
                                      </span>
                                    )}
                                    <div className="text-muted leading-snug">{chk.detail}</div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          {aiAnalysis.camRecommendations?.cutOrderNotes && (
                            <div
                              className="pt-2 border-t text-[11px] text-muted"
                              style={{ borderColor: 'var(--border-hairline)' }}
                            >
                              <strong className="text-[var(--text-primary)]">Ordem de corte sugerida:</strong>{' '}
                              {aiAnalysis.camRecommendations.cutOrderNotes}
                            </div>
                          )}
                        </div>

                        {/* 1-Click Before -> After Proposals */}
                        <AiProposalsPreviewList
                          proposals={aiProposals}
                          onToggleProposal={handleToggleProposal}
                          onApplySelected={handleApplySelectedProposals}
                          onResetApplied={handleResetAiAdjustments}
                          hasAppliedChanges={Boolean(aiModifiedPanels || aiAppliedCamParams)}
                          appliedLog={aiAppliedLog}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          )}
        </div>

        {/* Footer */}
        <div
          className="px-5 py-3 border-t flex flex-wrap items-center justify-between gap-2"
          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
        >
          <div className="flex items-center gap-1.5 text-[11px] text-muted">
            <FileCode2 className="w-3.5 h-3.5" />
            <span>
              Motor matemático local sempre ativo · IA opcional com prévia 1 clique
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border text-xs text-muted hover:text-[var(--text-primary)]"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              Cancelar
            </button>
            {parsed && previewData && (
              <>
                {onOpenMeshSlicer && /\.(stl|obj|3mf)$/i.test(parsed.name ?? '') && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenMeshSlicer();
                    }}
                    className="px-3.5 py-1.5 rounded-lg border border-amber-500/50 bg-amber-500/15 text-amber-300 text-xs font-semibold flex items-center gap-1.5 hover:bg-amber-500/25"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Fatiar em Camadas / Waffle 3D
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleCommit('2d')}
                  className="px-3.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 hover:border-[var(--accent)]"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  Importar na Chapa 2D
                </button>
                <button
                  type="button"
                  onClick={() => handleCommit('3d')}
                  className="btn-accent px-4 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5"
                >
                  <Box className="w-3.5 h-3.5" />
                  Importar e Remontar em 3D
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
