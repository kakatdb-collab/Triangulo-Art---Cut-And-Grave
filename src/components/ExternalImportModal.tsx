import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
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
import { CadPanel } from '../types/cad';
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

export interface ExternalImportCommitPayload {
  result: UniversalImportResult;
  panels: CadPanel[];
  projectName: string;
  reassemblyMode: ReassemblyMode;
  reassemblyReport: ReassemblyReport;
  applyDetectedThicknessMm: number | null;
  autoNest2D: boolean;
  targetViewport: '2d' | '3d';
}

interface ExternalImportModalProps {
  open: boolean;
  currentThicknessMm: number;
  onClose: () => void;
  onCommitImport: (payload: ExternalImportCommitPayload) => void;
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
  { id: 'box', label: 'Caixa / Estrutura', desc: 'Monta base, paredes, tampa e divisórias' },
  { id: 'slotted', label: 'Encaixe Cruzado', desc: 'Peças verticais entrecruzadas' },
  { id: 'stacked', label: 'Camadas / Relevo', desc: 'Empilha peças em camadas 3D' },
  { id: 'flat', label: 'Planificado', desc: 'Mantém peças deitadas na mesa' },
];

export const ExternalImportModal: React.FC<ExternalImportModalProps> = ({
  open,
  currentThicknessMm,
  onClose,
  onCommitImport,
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

  const previewData = useMemo(() => {
    if (!parsed) return null;
    const scaled = scalePanelsUniformly(parsed.panels, scaleFactor);
    const effectiveThickness =
      applyThickness && parsed.detectedThicknessMm
        ? parsed.detectedThicknessMm
        : currentThicknessMm;

    const { panels: assembled, report } =
      parsed.preserveExisting3D && reassemblyMode === 'auto'
        ? {
            panels: scaled,
            report: {
              modeUsed: 'box' as const,
              detectedThicknessMm: parsed.detectedThicknessMm,
              matchedPairs: Math.floor(scaled.length / 2),
              pieceCount: scaled.length,
              summary: `Orientação 3D original preservada (${scaled.length} peça(s)).`,
            },
          }
        : autoReassemblePanels3D(scaled, effectiveThickness, reassemblyMode);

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
  }, [parsed, scaleFactor, applyThickness, currentThicknessMm, reassemblyMode]);

  if (!open) return null;

  const handleFile = async (file: File) => {
    setLoading(true);
    setError(null);
    try {
      const result = await importExternalProjectFile(file);
      setParsed(result);
      setProjectName(result.name);
      setScaleFactor(1);
      setCustomScalePct('100');
      setReassemblyMode('auto');
      setApplyThickness(Boolean(result.detectedThicknessMm));
      setAutoNest2D(result.panels.length > 1);
    } catch (err) {
      setParsed(null);
      setError(err instanceof Error ? err.message : 'Erro ao ler o arquivo selecionado.');
    } finally {
      setLoading(false);
    }
  };

  const handleCommit = (targetViewport: '2d' | '3d') => {
    if (!parsed || !previewData) return;
    onCommitImport({
      result: parsed,
      panels: previewData.panels,
      projectName: projectName.trim() || parsed.name,
      reassemblyMode,
      reassemblyReport: previewData.report,
      applyDetectedThicknessMm:
        applyThickness && parsed.detectedThicknessMm ? parsed.detectedThicknessMm : null,
      autoNest2D,
      targetViewport,
    });
    setParsed(null);
    setError(null);
    onClose();
  };

  const resetSelection = () => {
    setParsed(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(2, 6, 23, 0.78)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden"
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
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-[var(--accent-soft)] text-[var(--accent)]">
              <FolderArchive className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Importar e Remontar Projeto Externo</h2>
              <p className="text-[11px] text-muted">
                Compatível com CorelDRAW, Illustrator, AutoCAD, Fusion 360, LightBurn, xTool, Bambu Suite e Etsy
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
                      O sistema separa automaticamente cada peça do desenho, identifica furos internos,
                      espessura dos encaixes e remonta a estrutura em 3D.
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
                  className="rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold">{parsed.formatLabel}</span>
                        <span className="text-[11px] font-mono text-[var(--accent)]">
                          {previewData.panels.length} peça(s) separada(s)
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

                {/* Project Name + Quick Metrics */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                    className="rounded-lg border px-3 py-2 flex items-center justify-between text-xs"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <div>
                      <div className="text-[10px] text-muted uppercase">Maior Peça</div>
                      <div className="font-mono font-semibold tabular-nums">
                        {Math.round(previewData.maxW)} × {Math.round(previewData.maxH)} mm
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] text-muted uppercase">Traços</div>
                      <div className="font-mono text-[11px]">
                        <span className="text-rose-400">{previewData.cutCount} corte</span>
                        {previewData.engraveCount > 0 && (
                          <span className="text-sky-400"> · {previewData.engraveCount} grav.</span>
                        )}
                        {previewData.scoreCount > 0 && (
                          <span className="text-emerald-400"> · {previewData.scoreCount} risco</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Scale & Unit Correction */}
                <div
                  className="rounded-xl border p-3.5 space-y-2.5"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-medium">
                      <Ruler className="w-3.5 h-3.5 text-[var(--accent)]" />
                      <span>Escala / Unidade do Arquivo</span>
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
                          if (Number.isFinite(n) && n > 0) setScaleFactor(n / 100);
                        }}
                        className="w-16 rounded border px-1.5 py-0.5 text-right font-mono text-xs bg-transparent"
                        style={{ borderColor: 'var(--border-hairline)' }}
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {SCALE_PRESETS.map((preset) => {
                      const active = Math.abs(scaleFactor - preset.factor) < 0.005;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setScaleFactor(preset.factor);
                            setCustomScalePct(String(Math.round(preset.factor * 100)));
                          }}
                          className={`px-2.5 py-1 rounded-md border text-[11px] transition-colors ${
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
                  className="rounded-xl border p-3.5 space-y-2.5"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 text-xs font-medium">
                      <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                      <span>Remontagem 3D Automática</span>
                    </div>
                    <span className="text-[11px] text-emerald-400">{previewData.report.summary}</span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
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

                  <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
                    {parsed.detectedThicknessMm && (
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={applyThickness}
                          onChange={(e) => setApplyThickness(e.target.checked)}
                          className="accent-[var(--accent)]"
                        />
                        <span>
                          Aplicar espessura detectada nos encaixes:{' '}
                          <strong className="font-mono text-[var(--accent)]">
                            {parsed.detectedThicknessMm.toFixed(1)} mm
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

                {/* Separated Pieces Preview List */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-muted">
                    <span className="font-semibold uppercase tracking-wider flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5" />
                      Peças Identificadas ({previewData.panels.length})
                    </span>
                    <span>Editáveis individualmente em 2D e 3D</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-36 overflow-y-auto pr-1">
                    {previewData.panels.slice(0, 18).map((p) => (
                      <div
                        key={p.id}
                        className="rounded-lg border px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-hairline)',
                        }}
                      >
                        <span className="truncate font-medium" title={p.label}>
                          {p.label}
                        </span>
                        <span className="font-mono text-[10px] text-muted shrink-0">
                          {Math.round(p.widthMm)}×{Math.round(p.heightMm)}
                        </span>
                      </div>
                    ))}
                    {previewData.panels.length > 18 && (
                      <div className="rounded-lg border px-2.5 py-1.5 text-[11px] text-muted flex items-center justify-center">
                        +{previewData.panels.length - 18} peça(s)...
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
            <span>Processamento 100% local com separação automática de peças</span>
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
