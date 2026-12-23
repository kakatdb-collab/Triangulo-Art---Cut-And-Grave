import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Eye,
  FileUp,
  Lasso,
  Loader2,
  Unlock,
  Wrench,
} from 'lucide-react';
import {
  AiAuditReport,
  AiChangeProposal,
  CadPanel,
  CostAndTimeMetrics,
  MachineProfile,
  MaterialPreset,
  PreCutGateReport,
  ProjectReferenceContext,
  ValidationIssue,
} from '../types/cad';
import { parseSvgToPanels } from '../engine/cadParsers';
import { LacImportResult } from '../engine/lacParser';
import {
  importExternalProjectFile,
  SUPPORTED_IMPORT_ACCEPT,
  UniversalImportResult,
} from '../engine/universalImporter';
import {
  buildAuditChangeProposals,
  EMPTY_PROJECT_REFERENCE_CONTEXT,
  hasReferenceContextData,
} from '../engine/hybridImportAiEngine';
import { ProjectReferenceBriefCard } from './ProjectReferenceBriefCard';
import { AiProposalsPreviewList } from './AiProposalsPreviewList';

interface ValidatorPanelProps {
  panels: CadPanel[];
  issues: ValidationIssue[];
  focusedIssueId: string | null;
  material: MaterialPreset;
  machine: MachineProfile;
  metrics: CostAndTimeMetrics;
  aiAudit: AiAuditReport | null;
  preCutGate?: PreCutGateReport;
  lastFixDetails?: string[];
  referenceContext?: ProjectReferenceContext;
  onChangeReferenceContext?: (next: ProjectReferenceContext) => void;
  onFocusIssue: (id: string) => void;
  onAutoFix: () => void;
  onFixSingleIssue?: (issue: ValidationIssue) => void;
  onApplyDetectedThickness?: (thicknessMm: number) => void;
  onImportPanels: (panels: CadPanel[], name: string, rawSvg?: string) => void;
  onImportLacProject?: (result: LacImportResult) => void;
  onImportUniversalProject?: (result: UniversalImportResult) => void;
  onOpenExternalImportModal?: () => void;
  onOpenLassoAtIssue?: (issue: ValidationIssue) => void;
  onRunAiAudit: () => Promise<void>;
  onApplyAiParams: (kerf?: number, speed?: number, power?: number, passes?: number) => void;
  onApplyAuditProposals?: (proposals: AiChangeProposal[]) => string[];
  onFocusAiRisk?: (risk: AiAuditReport['mechanicalRisks'][number]) => void;
  manualCutOverride?: boolean;
  onToggleManualCutOverride?: (next: boolean) => void;
  appliedAuditLog?: string[];
  onChangeAppliedAuditLog?: (next: string[]) => void;
}

const SAMPLE_FLAWED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="140mm" height="90mm" viewBox="0 0 140 90">
  <!-- Contorno externo aberto com falha de 3.2mm (pode corrigir com Auto-Corrigir ou Laço Unir) -->
  <path d="M5 5 L135 5 L135 85 L5 85 L5 8.2" fill="none" stroke="#FF0000" stroke-width="0.2" />
  <!-- Linha duplicada sobreposta -->
  <line x1="5" y1="5" x2="135" y2="5" stroke="#FF0000" stroke-width="0.2" />
  <!-- Vazado em anel (ex: letra O / medalhão) SEM sustentação: o miolo interno vai cair e virar um buraco! -->
  <circle cx="42" cy="45" r="20" fill="none" stroke="#FF0000" stroke-width="0.2" />
  <circle cx="42" cy="45" r="10" fill="none" stroke="#FF0000" stroke-width="0.2" />
  <!-- Dois segmentos abertos separados para testar a ferramenta Laço Unir manualmente -->
  <path d="M84 22 L114 22 L114 38" fill="none" stroke="#FF0000" stroke-width="0.2" />
  <path d="M114 41 L114 52 L84 52 L84 25" fill="none" stroke="#FF0000" stroke-width="0.2" />
  <!-- Rasgo de encaixe sem compensação de kerf (3.15mm para MDF 3mm -> ficará folgado) -->
  <rect x="84" y="66" width="26" height="3.15" fill="none" stroke="#FF0000" stroke-width="0.2" />
</svg>`;

export const ValidatorPanel: React.FC<ValidatorPanelProps> = ({
  issues,
  focusedIssueId,
  material,
  machine,
  metrics,
  aiAudit,
  preCutGate,
  lastFixDetails = [],
  referenceContext = EMPTY_PROJECT_REFERENCE_CONTEXT,
  onChangeReferenceContext,
  onFocusIssue,
  onAutoFix,
  onFixSingleIssue,
  onApplyDetectedThickness,
  onImportPanels,
  onImportLacProject,
  onImportUniversalProject,
  onOpenExternalImportModal,
  onOpenLassoAtIssue,
  onRunAiAudit,
  onApplyAiParams,
  onApplyAuditProposals,
  onFocusAiRisk,
  manualCutOverride = false,
  onToggleManualCutOverride,
  appliedAuditLog,
  onChangeAppliedAuditLog,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [importErr, setImportErr] = useState<string | null>(null);
  const [importInfo, setImportInfo] = useState<string | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [auditErr, setAuditErr] = useState<string | null>(null);
  const [localAppliedLog, setLocalAppliedLog] = useState<string[]>([]);
  const appliedLog = appliedAuditLog ?? localAppliedLog;
  const setAppliedLog = onChangeAppliedAuditLog ?? setLocalAppliedLog;
  const [briefExpanded, setBriefExpanded] = useState<boolean>(() =>
    hasReferenceContextData(referenceContext)
  );
  const [auditProposals, setAuditProposals] = useState<AiChangeProposal[]>([]);

  const criticalCount = issues.filter((i) => i.severity === 'critical').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const fixableCount = issues.filter((i) => i.autoFixable).length;
  const openVectorCount = issues.filter((i) => i.ruleCode === 'OPEN_PATH').length;

  const [importingFile, setImportingFile] = useState(false);

  // Rebuild Before -> After proposals whenever AI Audit or fixable count updates
  useEffect(() => {
    if (!aiAudit) {
      setAuditProposals([]);
      if (appliedLog.length > 0) setAppliedLog([]);
      return;
    }
    const nextProposals = buildAuditChangeProposals(aiAudit, {
      fixableIssueCount: fixableCount,
      material,
      referenceContext,
    });
    setAuditProposals(nextProposals);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiAudit, fixableCount, material, referenceContext]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportErr(null);
    setImportInfo(null);
    setImportingFile(true);
    try {
      const result = await importExternalProjectFile(file);
      setImportInfo(result.summary);
      if (onImportUniversalProject) {
        onImportUniversalProject(result);
      } else if (result.formatId === 'lac' && onImportLacProject) {
        onImportLacProject({
          name: result.name,
          panels: result.panels,
          layers: result.layers,
          sheetConfig: result.sheetConfig,
          material: result.material,
          machine: result.machine,
          boxSpec: result.boxSpec,
          patternConfig: result.patternConfig,
          textElements: result.textElements,
          artworkElements: result.artworkElements,
          rawSvg: result.rawSvg,
          sourceFormat: 'cutandgrave-lac',
          summary: result.summary,
        });
      } else {
        onImportPanels(result.panels, result.name, result.rawSvg);
      }
    } catch (err) {
      setImportErr(err instanceof Error ? err.message : 'Erro ao importar arquivo CAD.');
    } finally {
      setImportingFile(false);
    }
  };

  const triggerAudit = async () => {
    setAuditing(true);
    setAuditErr(null);
    setAppliedLog([]);
    try {
      await onRunAiAudit();
    } catch (err) {
      setAuditErr(err instanceof Error ? err.message : 'Erro ao executar auditoria IA.');
    } finally {
      setAuditing(false);
    }
  };

  const handleToggleAuditProposal = (id: string) => {
    setAuditProposals((prev) =>
      prev.map((p) => (p.id === id ? { ...p, selected: !p.selected } : p))
    );
  };

  const handleApplySelectedAuditProposals = () => {
    setAuditErr(null);
    try {
      if (onApplyAuditProposals) {
        const log = onApplyAuditProposals(auditProposals);
        setAppliedLog(log);
        return;
      }
      // Fallback if parent handler isn't provided
      const selected = auditProposals.filter((p) => p.selected);
      const log: string[] = [];
      for (const prop of selected) {
        if (prop.category === 'geometry_fix') {
          onAutoFix();
          log.push('Auto-correção geométrica aplicada.');
        } else if (prop.category === 'cam_params' && prop.payload) {
          onApplyAiParams(
            prop.payload.kerfMm,
            prop.payload.cutSpeedMmMin,
            prop.payload.cutPowerPct,
            prop.payload.cutPasses
          );
          log.push('Parâmetros de corte sugeridos aplicados.');
        }
      }
      setAppliedLog(log);
    } catch (err) {
      setAuditErr(
        err instanceof Error ? err.message : 'Erro ao aplicar as correções selecionadas.'
      );
    }
  };

  const contextSummaryParts: string[] = [];
  if (referenceContext.referencePhotoDataUrl) contextSummaryParts.push('Foto anexada');
  if (referenceContext.caliperThicknessMm) {
    contextSummaryParts.push(`Paquímetro ${referenceContext.caliperThicknessMm.toFixed(2)} mm`);
  }
  if (referenceContext.description.trim()) contextSummaryParts.push('Descrição');
  if (referenceContext.mechanicalNotes.trim()) contextSummaryParts.push('Notas mecânicas');

  return (
    <div className="flex flex-col h-full overflow-y-auto p-3.5 space-y-4 text-xs">
      <div className="space-y-1">
        <h3 className="font-display font-semibold text-sm">Validador Híbrido & Importador</h3>
        <p className="text-muted leading-relaxed">
          Motor matemático exato (11 regras CAD) + revisão visual IA com <strong>foto do projeto pronto</strong>,
          espessura real no paquímetro e prévia de mudanças em 1 clique.
        </p>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept={SUPPORTED_IMPORT_ACCEPT}
        onChange={handleUpload}
        className="hidden"
      />
      <div className="flex gap-2">
        <button
          type="button"
          disabled={importingFile}
          onClick={() => (onOpenExternalImportModal ? onOpenExternalImportModal() : fileRef.current?.click())}
          className="flex-1 py-2 px-2.5 rounded-md btn-accent font-medium flex items-center justify-center gap-1.5 disabled:opacity-60"
        >
          {importingFile ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileUp className="w-3.5 h-3.5" />}
          {importingFile ? 'Lendo arquivo...' : 'Importar & Remontar Projeto'}
        </button>
        <button
          type="button"
          onClick={() => {
            setImportErr(null);
            setImportInfo(null);
            const parsed = parseSvgToPanels(SAMPLE_FLAWED_SVG, 'Peça Teste com Falhas');
            onImportPanels(parsed, 'Peça Teste com Falhas', SAMPLE_FLAWED_SVG);
          }}
          className="py-2 px-2.5 rounded-md border border-hairline text-muted hover:text-[var(--text-primary)] whitespace-nowrap"
          title="Carrega um projeto com vetor aberto e vazado sem sustentação para testar a correção e o Laço"
        >
          Testar Falhas
        </button>
      </div>

      {importInfo && (
        <div className="p-2.5 rounded-md border border-[var(--success)]/40 bg-emerald-500/10 text-emerald-300 text-[11px]">
          {importInfo}
        </div>
      )}

      {importErr && (
        <div className="p-2.5 rounded-md border border-[var(--danger)] text-[var(--danger)]">{importErr}</div>
      )}

      {/* Deterministic summary bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 py-2 border-y border-hairline font-mono tabular-nums">
        <div className="flex items-center gap-2.5">
          <span className={criticalCount > 0 ? 'text-[var(--danger)] font-semibold' : 'text-[var(--success)]'}>
            {criticalCount} críticos
          </span>
          <span className="text-subtle">·</span>
          <span className={warningCount > 0 ? 'text-[var(--warning)] font-semibold' : 'text-muted'}>
            {warningCount} avisos
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {openVectorCount > 0 && onOpenLassoAtIssue && (
            <button
              type="button"
              onClick={() => {
                const firstOpen = issues.find((i) => i.ruleCode === 'OPEN_PATH');
                if (firstOpen) onOpenLassoAtIssue(firstOpen);
              }}
              className="px-2 py-1 rounded border border-amber-500/50 text-amber-300 hover:bg-amber-500/15 flex items-center gap-1 font-sans font-medium"
              title="Ativar ferramenta Laço no canvas para unir manualmente vetores abertos"
            >
              <Lasso className="w-3 h-3" />
              Laço
            </button>
          )}
          {fixableCount > 0 && (
            <button
              type="button"
              onClick={onAutoFix}
              className="px-2 py-1 rounded border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent-soft)] flex items-center gap-1 font-sans font-medium"
            >
              <Wrench className="w-3 h-3" />
              Auto-Corrigir ({fixableCount})
            </button>
          )}
        </div>
      </div>

      {/* Last Auto-Fix breakdown */}
      {lastFixDetails.length > 0 && (
        <div className="p-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 space-y-1 text-[11px]">
          <div className="font-medium text-emerald-300 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            Correções aplicadas automaticamente:
          </div>
          <ul className="pl-4 list-disc text-emerald-200/90 space-y-0.5">
            {lastFixDetails.map((d, idx) => (
              <li key={idx}>{d}</li>
            ))}
          </ul>
        </div>
      )}

      {/* 4-Pillar Quality Shield Matrix */}
      {preCutGate && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-1.5">
            {preCutGate.pillars.map((pillar) => (
              <div
                key={pillar.id}
                className={`p-2 rounded-lg border text-[10.5px] leading-snug ${
                  pillar.status === 'fail'
                    ? 'border-red-500/50 bg-red-500/10 text-red-200'
                    : pillar.status === 'warning'
                      ? 'border-amber-500/45 bg-amber-500/10 text-amber-200'
                      : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                }`}
              >
                <div className="font-semibold flex items-center justify-between gap-1">
                  <span className="truncate">{pillar.label}</span>
                  <span className="font-mono">
                    {pillar.status === 'fail' ? '✕' : pillar.status === 'warning' ? '!' : '✓'}
                  </span>
                </div>
                <div className="text-[10px] opacity-85 mt-0.5">{pillar.detail}</div>
              </div>
            ))}
          </div>

          {!preCutGate.canCut && onToggleManualCutOverride && (
            <label
              className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                manualCutOverride
                  ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:border-amber-400/70'
              }`}
            >
              <input
                type="checkbox"
                checked={manualCutOverride}
                onChange={(e) => onToggleManualCutOverride(e.target.checked)}
                className="mt-0.5 accent-amber-400"
              />
              <div className="space-y-0.5 text-[11px] leading-snug">
                <div className="font-semibold flex items-center gap-1.5">
                  <Unlock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  Liberar corte manualmente mesmo sabendo dos erros
                </div>
                <div className="text-[10px] opacity-85">
                  {manualCutOverride
                    ? 'Corte liberado sob sua responsabilidade. A trava volta automaticamente ao trocar de chapa ou projeto.'
                    : 'Ative esta opção se você já revisou os avisos e deseja iniciar o corte mesmo com erros detectados.'}
                </div>
              </div>
            </label>
          )}
        </div>
      )}

      {/* Deterministic Issue List */}
      <div className="space-y-2">
        {issues.length === 0 ? (
          <div className="p-3 rounded-lg border border-hairline surface-elevated flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0 mt-0.5" />
            <div>
              <div className="font-medium text-[var(--success)]">Geometria aprovada nas 11 regras CAD</div>
              <div className="text-muted mt-0.5">
                Fechamentos perfeitos (0.00 mm), encaixes calibrados, sem ilhas soltas, duplicatas, colisões ou violações da mesa {machine.bedWidthMm}×{machine.bedHeightMm} mm.
              </div>
            </div>
          </div>
        ) : (
          issues.map((issue) => {
            const active = focusedIssueId === issue.id;
            return (
              <div
                key={issue.id}
                onClick={() => onFocusIssue(issue.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    onFocusIssue(issue.id);
                  }
                }}
                className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'border-fuchsia-500 bg-fuchsia-500/15 ring-1 ring-fuchsia-500/40'
                    : 'border-hairline surface-elevated hover:border-fuchsia-400/60'
                }`}
              >
                <div className="flex items-start gap-2">
                  {issue.severity === 'critical' ? (
                    <AlertCircle className="w-3.5 h-3.5 text-fuchsia-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-[var(--warning)] shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-medium text-[var(--text-primary)]">{issue.title}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-fuchsia-300 text-[10px] font-medium flex items-center gap-0.5">
                          <Eye className="w-2.5 h-2.5" />
                          Ver no 2D
                        </span>
                        {issue.autoFixable && onFixSingleIssue && (
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onFixSingleIssue(issue);
                            }}
                            className="px-1.5 py-0.5 rounded border border-[var(--accent)]/60 text-[var(--accent)] hover:bg-[var(--accent-soft)] text-[10px] font-medium flex items-center gap-0.5 shrink-0"
                            title="Corrigir apenas este problema automaticamente"
                          >
                            <Wrench className="w-2.5 h-2.5" />
                            Corrigir
                          </button>
                        )}
                        {issue.ruleCode === 'JOINT_MISMATCH' &&
                          issue.detectedThicknessMm !== undefined &&
                          onApplyDetectedThickness && (
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                onApplyDetectedThickness(issue.detectedThicknessMm!);
                              }}
                              className="px-1.5 py-0.5 rounded border border-emerald-500/55 text-emerald-300 hover:bg-emerald-500/15 text-[10px] font-medium shrink-0"
                              title={`Ajustar a espessura do material para ${issue.detectedThicknessMm.toFixed(1)} mm`}
                            >
                              Ajustar p/ {issue.detectedThicknessMm.toFixed(1)} mm
                            </button>
                          )}
                        {issue.ruleCode === 'OPEN_PATH' && onOpenLassoAtIssue && (
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onOpenLassoAtIssue(issue);
                            }}
                            className="px-1.5 py-0.5 rounded border border-amber-500/45 text-amber-300 hover:bg-amber-500/15 text-[10px] flex items-center gap-1 shrink-0"
                            title="Ir para esta abertura e ativar a ferramenta Laço Unir"
                          >
                            <Lasso className="w-2.5 h-2.5" />
                            Laço
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="text-[11px] text-muted mt-0.5 leading-snug">{issue.message}</div>
                    {issue.suggestedFix && (
                      <div className="text-[10.5px] text-[var(--accent)] mt-1 leading-snug">
                        <span className="font-semibold">Como corrigir:</span> {issue.suggestedFix}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Cost & Time Workshop Estimator */}
      <div className="p-3 rounded-lg border border-hairline surface-elevated space-y-1.5">
        <div className="font-medium text-[11px] text-muted">Estimativa Realista de Corte & Custo</div>
        <div className="grid grid-cols-2 gap-y-1 font-mono tabular-nums text-[11px]">
          <span className="text-muted">Corte / Gravação</span>
          <span className="text-right">
            {(metrics.totalCutLengthMm / 1000).toFixed(2)}m / {(metrics.totalEngraveLengthMm / 1000).toFixed(2)}m
          </span>
          <span className="text-muted">Tempo estimado</span>
          <span className="text-right">
            {Math.floor(metrics.estimatedSeconds / 60)}m {metrics.estimatedSeconds % 60}s
          </span>
          <span className="text-muted">Aproveitamento</span>
          <span className="text-right">
            {metrics.sheetUtilizationPct}% ({metrics.boundingWidthMm.toFixed(0)}×{metrics.boundingHeightMm.toFixed(0)} mm)
          </span>
          <span className="text-muted">Custo estimado</span>
          <span className="text-right font-semibold text-[var(--text-primary)]">
            R$ {metrics.totalCostBRL.toFixed(2)}
          </span>
        </div>
      </div>

      {/* Hybrid AI Mechanical Engineering Audit + Reference Photo Context */}
      <div className="pt-2 border-t border-hairline space-y-2.5">
        {onChangeReferenceContext && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setBriefExpanded((prev) => !prev)}
              className="w-full px-3 py-2 rounded-lg border border-hairline surface-elevated flex items-center justify-between gap-2 text-left hover:border-[var(--accent)]/60 transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Camera className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                <div className="min-w-0">
                  <div className="text-[11.5px] font-medium text-[var(--text-primary)] truncate">
                    Foto & Ficha do Projeto Pronto
                  </div>
                  <div className="text-[10px] text-muted truncate font-mono tabular-nums">
                    {contextSummaryParts.length > 0
                      ? contextSummaryParts.join(' · ')
                      : 'Anexe foto, paquímetro e finalidade para auditoria IA'}
                  </div>
                </div>
              </div>
              {briefExpanded ? (
                <ChevronUp className="w-3.5 h-3.5 text-muted shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-muted shrink-0" />
              )}
            </button>

            {briefExpanded && (
              <ProjectReferenceBriefCard
                value={referenceContext}
                onChange={onChangeReferenceContext}
                currentMaterialThicknessMm={material.thicknessMm}
                compact
              />
            )}
          </div>
        )}

        <button
          type="button"
          disabled={auditing}
          onClick={triggerAudit}
          className="w-full py-2 px-3 rounded-md border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent-soft)] font-medium flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          {auditing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Cpu className="w-3.5 h-3.5" />}
          {auditing
            ? 'Auditando geometria + foto com IA...'
            : referenceContext.referencePhotoDataUrl
              ? 'Executar Auditoria Híbrida IA (2D + Foto)'
              : 'Executar Auditoria Mecânica IA'}
        </button>

        {auditErr && (
          <div className="p-2.5 rounded-lg border border-rose-500/50 bg-rose-500/12 text-rose-200 space-y-2">
            <div className="leading-snug">{auditErr}</div>
            <button
              type="button"
              disabled={auditing}
              onClick={triggerAudit}
              className="px-2.5 py-1 rounded border border-rose-400/50 text-rose-100 hover:bg-rose-500/20 text-[11px] font-medium"
            >
              Tentar novamente
            </button>
          </div>
        )}

        {aiAudit && (
          <div className="space-y-2.5">
            <div className="p-3 rounded-lg border border-hairline surface-elevated space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-display font-semibold">Parecer de Engenharia IA</span>
                <span
                  className={`font-mono text-[11px] font-semibold ${
                    aiAudit.verdict === 'approved'
                      ? 'text-[var(--success)]'
                      : aiAudit.verdict === 'caution'
                        ? 'text-[var(--warning)]'
                        : 'text-[var(--danger)]'
                  }`}
                >
                  {aiAudit.verdict === 'approved'
                    ? 'APROVADO'
                    : aiAudit.verdict === 'caution'
                      ? 'ATENÇÃO'
                      : 'BLOQUEADO'}
                </span>
              </div>

              <p className="text-muted leading-relaxed">{aiAudit.summary}</p>

              <div className="pt-1.5 border-t border-hairline">
                <div className="text-[11px] font-medium mb-0.5">
                  Análise de Encaixes & Kerf ({material.name})
                </div>
                <p className="text-[11px] text-muted leading-relaxed">{aiAudit.fitAnalysis}</p>
              </div>

              {aiAudit.photoAlignmentSummary && (
                <div className="pt-1.5 border-t border-hairline space-y-1.5">
                  <div className="text-[11px] font-medium">Conferência com Foto & Finalidade</div>
                  <p className="text-[11px] text-muted leading-relaxed">
                    {aiAudit.photoAlignmentSummary}
                  </p>
                  {aiAudit.missingOrMismatchAlerts && aiAudit.missingOrMismatchAlerts.length > 0 && (
                    <div className="space-y-1">
                      {aiAudit.missingOrMismatchAlerts.map((alert, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            if (alert.panelLabel && onFocusAiRisk) {
                              onFocusAiRisk({
                                title: alert.title,
                                severity: alert.status === 'ok' ? 'info' : 'warning',
                                detail: alert.detail,
                                fix: '',
                                panelLabel: alert.panelLabel,
                              });
                            }
                          }}
                          className="w-full text-left flex items-start gap-1.5 text-[11px] py-1 hover:text-[var(--text-primary)]"
                        >
                          <span
                            className={`font-mono font-semibold shrink-0 ${
                              alert.status === 'ok'
                                ? 'text-emerald-400'
                                : alert.status === 'missing_part' || alert.status === 'fit_mismatch'
                                  ? 'text-rose-400'
                                  : 'text-amber-300'
                            }`}
                          >
                            {alert.status === 'ok' ? '✓' : alert.status === 'missing_part' ? '✕' : '!'}
                          </span>
                          <span className="min-w-0 text-muted">
                            <strong className="text-[var(--text-primary)]">{alert.title}</strong>
                            {alert.panelLabel ? (
                              <span className="ml-1 font-mono text-[10px] text-fuchsia-300">
                                [{alert.panelLabel}]
                              </span>
                            ) : null}
                            {' — '}
                            {alert.detail}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {aiAudit.cutOrderNotes && (
                <div className="pt-1.5 border-t border-hairline text-[11px] text-muted">
                  <strong className="text-[var(--text-primary)]">Ordem de corte:</strong>{' '}
                  {aiAudit.cutOrderNotes}
                </div>
              )}

              {aiAudit.mechanicalRisks.length > 0 && (
                <div className="space-y-1.5 pt-1.5 border-t border-hairline">
                  <div className="text-[11px] font-medium">
                    Riscos Apontados (clique para marcar no 2D)
                  </div>
                  {aiAudit.mechanicalRisks.map((r, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => onFocusAiRisk?.(r)}
                      className="w-full text-left p-2 rounded-md border border-hairline bg-black/15 hover:border-fuchsia-400/70 hover:bg-fuchsia-500/10 transition-colors space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-medium text-[var(--text-primary)] text-[11px]">
                          {r.title}
                          {r.panelLabel ? (
                            <span className="ml-1.5 font-mono text-[10px] text-fuchsia-300">[{r.panelLabel}]</span>
                          ) : null}
                        </span>
                        <span className="text-fuchsia-300 text-[10px] font-medium flex items-center gap-0.5 shrink-0">
                          <Eye className="w-2.5 h-2.5" />
                          Ver no 2D
                        </span>
                      </div>
                      <div className="text-[11px] text-muted leading-snug">{r.detail}</div>
                      <div className="text-[10.5px] text-[var(--accent)] leading-snug">
                        <strong>Solução:</strong> {r.fix}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 1-Click Before -> After Audit Proposals */}
            <AiProposalsPreviewList
              proposals={auditProposals}
              onToggleProposal={handleToggleAuditProposal}
              onApplySelected={handleApplySelectedAuditProposals}
              appliedLog={appliedLog}
              applyButtonLabel={`Aplicar Selecionadas em 1 Clique (${auditProposals.filter((p) => p.selected).length})`}
            />
          </div>
        )}
      </div>
    </div>
  );
};
