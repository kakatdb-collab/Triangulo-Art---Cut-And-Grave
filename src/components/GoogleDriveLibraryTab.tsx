import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  ClipboardCheck,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  Folder,
  FolderInput,
  FolderKanban,
  HardDriveDownload,
  HardDriveUpload,
  RefreshCw,
  Search,
  Share2,
  Sparkles,
  Wrench,
} from 'lucide-react';
import {
  CadPanel,
  CutLayerConfig,
  MachineProfile,
  MaterialPreset,
  SheetConfig,
} from '../types/cad';
import {
  collectDriveLaserFilesRecursive,
  DEFAULT_USER_DRIVE_FOLDER_ID,
  downloadDriveFileText,
  DriveAuthExpiredError,
  DriveItem,
  extractDriveFolderId,
  findReviewedRootFolder,
  listDriveFolderContents,
  REVIEWED_ROOT_FOLDER_NAME,
  uploadBatchRevisionResultToDrive,
} from '../lib/googleDrive';
import { parseDxfToPanels, parseSvgToPanels } from '../engine/cadParsers';
import { autoFixPanels, validatePanels } from '../engine/validator';
import { exportToSvg } from '../engine/exporters';
import { getTotalSheetCount } from '../engine/sheetEngine';
import { generateParametricBoxPanels } from '../engine/boxGenerator';

export interface BatchReviewedItemReport {
  driveFileId: string;
  fileName: string;
  relativeFolderPath: string;
  fileExt: 'svg' | 'dxf' | 'json';
  status: 'aprovado' | 'corrigido' | 'atencao' | 'erro';
  issuesBefore: number;
  criticalBefore: number;
  fixedCount: number;
  issuesAfter: number;
  criticalAfter: number;
  panelCount: number;
  sheetCount: number;
  summary: string;
  fixesAppliedDetails: string[];
  remainingIssuesDetails: string[];
  correctedSvgContent?: string;
  rawOriginalContent?: string;
}

interface GoogleDriveLibraryTabProps {
  driveAccessToken: string | null;
  activeMaterial: MaterialPreset;
  activeMachine: MachineProfile;
  layers: CutLayerConfig[];
  sheetConfig: SheetConfig;
  onConnectGoogleDrive: () => Promise<void>;
  onTokenExpired: () => void;
  onOpenDriveFile: (params: {
    fileName: string;
    fileExt: 'svg' | 'dxf' | 'json';
    content: string;
    driveFileId: string;
  }) => void;
  onBatchCatalogReviewed?: (items: BatchReviewedItemReport[]) => void;
  onLogDriveActivity?: (action: string, summary: string, details?: string) => void;
}

interface Crumb {
  id: string | null;
  name: string;
  sharedWithMe?: boolean;
}

export const GoogleSignInButton: React.FC<{
  onClick: () => void;
  loading?: boolean;
  label?: string;
}> = ({ onClick, loading, label = 'Entrar com o Google' }) => (
  <button
    type="button"
    disabled={loading}
    onClick={onClick}
    className="inline-flex items-center gap-3 px-4 py-2 rounded-md bg-white text-[#1f1f1f] border border-[#747775] hover:bg-[#f8f9fa] active:bg-[#eef1f5] font-medium text-xs shadow-sm transition-colors disabled:opacity-60 cursor-pointer"
  >
    <svg viewBox="0 0 48 48" className="w-4 h-4 shrink-0" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
    <span>{loading ? 'Conectando...' : label}</span>
  </button>
);

function buildBatchLogText(params: {
  folderName: string;
  folderId: string;
  materialName: string;
  machineName: string;
  sheetConfig: SheetConfig;
  results: BatchReviewedItemReport[];
  generatedAtIso: string;
}): string {
  const corrected = params.results.filter((r) => r.status === 'corrigido').length;
  const approved = params.results.filter((r) => r.status === 'aprovado').length;
  const attention = params.results.filter((r) => r.status === 'atencao').length;
  const errored = params.results.filter((r) => r.status === 'erro').length;

  const lines: string[] = [
    '====================================================================',
    'CUT AND GRAVE — LOG DE REVISÃO E CORREÇÕES EM LOTE (GOOGLE DRIVE)',
    '====================================================================',
    `Data/Hora:       ${new Date(params.generatedAtIso).toLocaleString('pt-BR')}`,
    `Pasta analisada: ${params.folderName} (ID: ${params.folderId})`,
    `Máquina base:    ${params.machineName}`,
    `Material base:   ${params.materialName}`,
    `Chapa padrão:    ${params.sheetConfig.widthMm} × ${params.sheetConfig.heightMm} mm (margem ${params.sheetConfig.marginMm} mm)`,
    '--------------------------------------------------------------------',
    `RESUMO DO LOTE (${params.results.length} projetos avaliados):`,
    `  • Aprovados sem erros:   ${approved}`,
    `  • Corrigidos automático: ${corrected}`,
    `  • Atenção manual:        ${attention}`,
    `  • Erros de leitura:      ${errored}`,
    '====================================================================',
    '',
  ];

  params.results.forEach((item, idx) => {
    lines.push(`[${String(idx + 1).padStart(2, '0')}] ${item.fileName}`);
    lines.push(`    Subpasta:         ${item.relativeFolderPath}`);
    lines.push(`    Status final:     ${item.status.toUpperCase()}`);
    lines.push(`    Peças / Chapas:   ${item.panelCount} peça(s) em ${item.sheetCount} chapa(s)`);
    lines.push(
      `    Diagnóstico:      ${item.issuesBefore} alerta(s) antes (${item.criticalBefore} crítico(s)) -> ${item.fixedCount} correção(ões) aplicada(s) -> ${item.issuesAfter} alerta(s) restante(s)`
    );
    lines.push(`    Resumo:           ${item.summary}`);
    if (item.fixesAppliedDetails.length > 0) {
      lines.push(`    Correções feitas:`);
      item.fixesAppliedDetails.forEach((d) => lines.push(`      + ${d}`));
    }
    if (item.remainingIssuesDetails.length > 0) {
      lines.push(`    Alertas restantes:`);
      item.remainingIssuesDetails.forEach((d) => lines.push(`      ! ${d}`));
    }
    lines.push('');
  });

  lines.push('Fim do relatório gerado automaticamente pelo Cut And Grave.');
  return lines.join('\n');
}

export const GoogleDriveLibraryTab: React.FC<GoogleDriveLibraryTabProps> = ({
  driveAccessToken,
  activeMaterial,
  activeMachine,
  layers,
  sheetConfig,
  onConnectGoogleDrive,
  onTokenExpired,
  onOpenDriveFile,
  onBatchCatalogReviewed,
  onLogDriveActivity,
}) => {
  const [connecting, setConnecting] = useState(false);
  const [crumbs, setCrumbs] = useState<Crumb[]>([{ id: null, name: 'Meu Drive' }]);
  const [items, setItems] = useState<DriveItem[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [folderUrlInput, setFolderUrlInput] = useState('');

  // Batch Review (10 Projects) state
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchStatusMsg, setBatchStatusMsg] = useState('');
  const [batchResults, setBatchResults] = useState<BatchReviewedItemReport[] | null>(null);
  const [batchLogText, setBatchLogText] = useState('');
  const [batchTargetFolderId, setBatchTargetFolderId] = useState<string | null>(null);
  const [batchTargetFolderName, setBatchTargetFolderName] = useState('');
  const [confirmBatchUploadOpen, setConfirmBatchUploadOpen] = useState(false);
  const [batchUploading, setBatchUploading] = useState(false);
  const [batchUploadSuccessMsg, setBatchUploadSuccessMsg] = useState<string | null>(null);

  const currentCrumb = crumbs[crumbs.length - 1];

  const loadFolder = async (
    crumb: Crumb,
    searchQuery: string,
    pageToken?: string,
    append = false
  ) => {
    if (!driveAccessToken) return;
    setError(null);
    if (append) setLoadingMore(true);
    else setLoading(true);
    try {
      const res = await listDriveFolderContents(driveAccessToken, {
        folderId: crumb.id,
        sharedWithMe: crumb.sharedWithMe,
        search: searchQuery || undefined,
        pageToken,
      });
      setItems((prev) => (append ? [...prev, ...res.items] : res.items));
      setNextPageToken(res.nextPageToken);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        onTokenExpired();
      }
      setError(err instanceof Error ? err.message : 'Erro ao listar arquivos do Google Drive.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (driveAccessToken) {
      void loadFolder(currentCrumb, activeSearch);
    } else {
      setItems([]);
      setNextPageToken(undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driveAccessToken, currentCrumb, activeSearch]);

  const handleConnect = async () => {
    setConnecting(true);
    setError(null);
    try {
      await onConnectGoogleDrive();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login cancelado ou bloqueado pelo navegador.');
    } finally {
      setConnecting(false);
    }
  };

  const handleOpenPinnedUserFolder = () => {
    setActiveSearch('');
    setSearchInput('');
    setCrumbs([
      { id: null, name: 'Meu Drive' },
      { id: DEFAULT_USER_DRIVE_FOLDER_ID, name: 'Pasta Principal (1brYlx...)' },
    ]);
  };

  const handleOpenFolderUrl = () => {
    const id = extractDriveFolderId(folderUrlInput);
    if (!id) {
      setError('Cole um link válido de pasta do Google Drive (ex: https://drive.google.com/drive/folders/...).');
      return;
    }
    setActiveSearch('');
    setSearchInput('');
    setCrumbs([
      { id: null, name: 'Meu Drive' },
      { id, name: 'Pasta Vinculada' },
    ]);
    setFolderUrlInput('');
  };

  const handleOpenReviewedFolder = async () => {
    if (!driveAccessToken) return;
    setLoading(true);
    setError(null);
    try {
      const revId = await findReviewedRootFolder(driveAccessToken);
      if (!revId) {
        setError(
          `A pasta "${REVIEWED_ROOT_FOLDER_NAME}" ainda não foi criada. Aprove um projeto ou conclua uma revisão em lote para criá-la automaticamente.`
        );
        setLoading(false);
        return;
      }
      setActiveSearch('');
      setSearchInput('');
      setCrumbs([
        { id: null, name: 'Meu Drive' },
        { id: revId, name: REVIEWED_ROOT_FOLDER_NAME },
      ]);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) onTokenExpired();
      setError(err instanceof Error ? err.message : 'Erro ao localizar pasta de revisados.');
      setLoading(false);
    }
  };

  const handleDownloadAndLoad = async (item: DriveItem) => {
    if (!driveAccessToken || item.isFolder || item.fileExt === 'folder' || item.fileExt === 'other') return;
    setDownloadingId(item.id);
    setError(null);
    try {
      const text = await downloadDriveFileText(driveAccessToken, item.id);
      onOpenDriveFile({
        fileName: item.name,
        fileExt: item.fileExt,
        content: text,
        driveFileId: item.id,
      });
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) onTokenExpired();
      setError(err instanceof Error ? err.message : 'Não foi possível baixar o arquivo do Drive.');
    } finally {
      setDownloadingId(null);
    }
  };

  /**
   * Picks up to 10 laser files from the current folder (or the pinned user folder
   * 1brYlxtl2NxI0C2Ac3R0PfsjyqdVTX7ol when at root), validates each against machine/sheet/kerf
   * rules, runs Auto-Fix where applicable, and builds a full correction log.
   */
  const handleRunBatchReview10 = async (overrideFolderId?: string, overrideFolderName?: string) => {
    if (!driveAccessToken) return;
    const targetId = overrideFolderId ?? currentCrumb.id ?? DEFAULT_USER_DRIVE_FOLDER_ID;
    const targetName =
      overrideFolderName ??
      (currentCrumb.id ? currentCrumb.name : 'Pasta Principal (1brYlxtl2NxI0C2Ac3R0PfsjyqdVTX7ol)');

    setBatchRunning(true);
    setBatchUploadSuccessMsg(null);
    setError(null);
    setBatchTargetFolderId(targetId);
    setBatchTargetFolderName(targetName);
    setBatchStatusMsg(`Varrendo pasta "${targetName}" em busca de até 10 projetos (.svg, .dxf, .json)...`);

    try {
      const files = await collectDriveLaserFilesRecursive(
        driveAccessToken,
        targetId,
        10,
        (found, folders) => {
          setBatchStatusMsg(`Escaneando subpastas (${folders}) · ${found}/10 projetos encontrados...`);
        }
      );

      if (files.length === 0) {
        setError(
          `Nenhum arquivo .SVG, .DXF ou .lasercraft.json encontrado em "${targetName}". Verifique se você tem acesso à pasta na conta Google conectada.`
        );
        setBatchRunning(false);
        return;
      }

      const reports: BatchReviewedItemReport[] = [];

      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        setBatchStatusMsg(`Revisando [${i + 1}/${files.length}] ${f.name}...`);
        try {
          const raw = await downloadDriveFileText(driveAccessToken, f.id);
          let parsedPanels: CadPanel[] = [];

          if (f.fileExt === 'svg') {
            parsedPanels = parseSvgToPanels(raw, f.name.replace(/\.svg$/i, ''));
          } else if (f.fileExt === 'dxf') {
            parsedPanels = parseDxfToPanels(raw, f.name.replace(/\.dxf$/i, ''));
          } else if (f.fileExt === 'json') {
            const parsedJson = JSON.parse(raw) as {
              parametricSpec?: Parameters<typeof generateParametricBoxPanels>[0];
              svgSource?: string;
            };
            if (parsedJson.parametricSpec) {
              parsedPanels = generateParametricBoxPanels(
                parsedJson.parametricSpec,
                activeMaterial,
                activeMachine,
                sheetConfig
              );
            } else if (parsedJson.svgSource) {
              parsedPanels = parseSvgToPanels(parsedJson.svgSource, f.name);
            }
          }

          if (parsedPanels.length === 0) {
            reports.push({
              driveFileId: f.id,
              fileName: f.name,
              relativeFolderPath: f.relativeFolderPath,
              fileExt: f.fileExt as 'svg' | 'dxf' | 'json',
              status: 'erro',
              issuesBefore: 1,
              criticalBefore: 1,
              fixedCount: 0,
              issuesAfter: 1,
              criticalAfter: 1,
              panelCount: 0,
              sheetCount: 0,
              summary: 'Arquivo sem vetores cortáveis reconhecidos.',
              fixesAppliedDetails: [],
              remainingIssuesDetails: ['Nenhuma geometria vetorial extraída do arquivo.'],
              rawOriginalContent: raw,
            });
            continue;
          }

          const beforeIssues = validatePanels(parsedPanels, activeMaterial, activeMachine, sheetConfig);
          const criticalBefore = beforeIssues.filter((x) => x.severity === 'critical').length;

          let finalPanels = parsedPanels;
          let fixedCount = 0;
          const fixesAppliedDetails: string[] = [];

          if (beforeIssues.length > 0) {
            const autoFixed = autoFixPanels(parsedPanels, activeMachine, sheetConfig);
            finalPanels = autoFixed.panels;
            fixedCount = autoFixed.fixedCount;
            if (fixedCount > 0) {
              const beforeRules = Array.from(new Set(beforeIssues.map((iss) => iss.title)));
              fixesAppliedDetails.push(
                `${fixedCount} ajuste(s) automático(s) aplicados (fechamento de contornos, micro-segmentos, duplicatas e/ou redistribuição em chapas ${sheetConfig.widthMm}×${sheetConfig.heightMm}mm).`
              );
              beforeRules.slice(0, 3).forEach((r) => fixesAppliedDetails.push(`Tratado: ${r}`));
            }
          }

          const afterIssues = validatePanels(finalPanels, activeMaterial, activeMachine, sheetConfig);
          const criticalAfter = afterIssues.filter((x) => x.severity === 'critical').length;
          const sheetCount = getTotalSheetCount(finalPanels);
          const correctedSvgContent = exportToSvg(finalPanels, layers);

          const status: BatchReviewedItemReport['status'] =
            criticalAfter > 0 ? 'atencao' : fixedCount > 0 ? 'corrigido' : 'aprovado';

          const summary =
            status === 'aprovado'
              ? `Pronto para corte em ${sheetCount} chapa(s), sem erros críticos.`
              : status === 'corrigido'
              ? `Corrigido automaticamente (${fixedCount} ajuste(s)) — pronto para corte em ${sheetCount} chapa(s).`
              : `Aplicadas ${fixedCount} correção(ões), mas ainda há ${criticalAfter} alerta(s) crítico(s) para conferência manual.`;

          reports.push({
            driveFileId: f.id,
            fileName: f.name,
            relativeFolderPath: f.relativeFolderPath,
            fileExt: f.fileExt as 'svg' | 'dxf' | 'json',
            status,
            issuesBefore: beforeIssues.length,
            criticalBefore,
            fixedCount,
            issuesAfter: afterIssues.length,
            criticalAfter,
            panelCount: finalPanels.length,
            sheetCount,
            summary,
            fixesAppliedDetails,
            remainingIssuesDetails: afterIssues.slice(0, 4).map((iss) => `${iss.title}: ${iss.message}`),
            correctedSvgContent,
            rawOriginalContent: raw,
          });
        } catch (fileErr) {
          reports.push({
            driveFileId: f.id,
            fileName: f.name,
            relativeFolderPath: f.relativeFolderPath,
            fileExt: f.fileExt as 'svg' | 'dxf' | 'json',
            status: 'erro',
            issuesBefore: 1,
            criticalBefore: 1,
            fixedCount: 0,
            issuesAfter: 1,
            criticalAfter: 1,
            panelCount: 0,
            sheetCount: 0,
            summary: fileErr instanceof Error ? fileErr.message : 'Falha ao ler arquivo.',
            fixesAppliedDetails: [],
            remainingIssuesDetails: ['Erro ao baixar ou interpretar o arquivo.'],
          });
        }
      }

      const logText = buildBatchLogText({
        folderName: targetName,
        folderId: targetId,
        materialName: activeMaterial.name,
        machineName: activeMachine.name,
        sheetConfig,
        results: reports,
        generatedAtIso: new Date().toISOString(),
      });

      setBatchResults(reports);
      setBatchLogText(logText);
      onBatchCatalogReviewed?.(reports);

      const corrCount = reports.filter((r) => r.status === 'corrigido').length;
      const okCount = reports.filter((r) => r.status === 'aprovado').length;
      onLogDriveActivity?.(
        'drive.batch_review',
        `Revisão em lote de ${reports.length} projeto(s) no Google Drive (${okCount} aprovados, ${corrCount} corrigidos)`,
        `Pasta: ${targetName} (${targetId})`
      );
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) onTokenExpired();
      setError(err instanceof Error ? err.message : 'Erro durante a revisão em lote.');
    } finally {
      setBatchRunning(false);
      setBatchStatusMsg('');
    }
  };

  const handleDownloadLogTxt = () => {
    if (!batchLogText) return;
    const dateStamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob([batchLogText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `LOG_REVISAO_CORRECOES_${dateStamp}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleConfirmUploadBatchToDrive = async () => {
    if (!driveAccessToken || !batchResults) return;
    setBatchUploading(true);
    setError(null);
    try {
      const now = new Date();
      const dateLabel = `${now.toISOString().slice(0, 10)}_${String(now.getHours()).padStart(2, '0')}h${String(now.getMinutes()).padStart(2, '0')}`;
      const logFilename = `LOG_REVISAO_CORRECOES_${dateLabel}.txt`;
      const logJsonFilename = `LOG_REVISAO_CORRECOES_${dateLabel}.json`;

      const revisedItems = batchResults
        .filter((r) => r.correctedSvgContent && r.status !== 'erro')
        .map((r) => {
          const cleanBase =
            r.fileName
              .replace(/\.(svg|dxf|lasercraft\.json|json)$/i, '')
              .replace(/[^a-zA-Z0-9_-]+/g, '_') || 'projeto';
          return {
            svgFilename: `${cleanBase}_REVISADO.svg`,
            svgContent: r.correctedSvgContent!,
            description: `${r.status.toUpperCase()} | ${r.summary}`,
          };
        });

      const uploadRes = await uploadBatchRevisionResultToDrive(driveAccessToken, {
        targetFolderId: batchTargetFolderId,
        batchDateLabel: dateLabel,
        logFilename,
        logText: batchLogText,
        logJsonFilename,
        logJson: JSON.stringify(
          {
            generatedAt: now.toISOString(),
            folderId: batchTargetFolderId,
            folderName: batchTargetFolderName,
            machine: activeMachine.name,
            material: activeMaterial.name,
            sheetConfig,
            projects: batchResults.map(({ correctedSvgContent: _s, rawOriginalContent: _r, ...meta }) => meta),
          },
          null,
          2
        ),
        revisedItems,
      });

      setConfirmBatchUploadOpen(false);
      setBatchUploadSuccessMsg(
        `Concluído (${uploadRes.uploadedFilesCount} arquivos gravados)! ${uploadRes.logDestinationNote}`
      );
      onLogDriveActivity?.(
        'drive.batch_upload_log',
        `Enviados ${revisedItems.length} projetos revisados + ${logFilename} ao Google Drive`,
        uploadRes.logDestinationNote
      );
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) onTokenExpired();
      setError(err instanceof Error ? err.message : 'Erro ao salvar lote revisado e log no Google Drive.');
    } finally {
      setBatchUploading(false);
    }
  };

  // Signed-out / token-not-yet-granted view
  if (!driveAccessToken) {
    return (
      <div className="py-8 px-6 rounded-xl border border-hairline surface-elevated text-center space-y-4">
        <div className="w-11 h-11 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] mx-auto flex items-center justify-center">
          <HardDriveDownload className="w-5 h-5" />
        </div>
        <div className="space-y-1.5 max-w-lg mx-auto">
          <h3 className="font-display font-semibold text-sm">Conectar Biblioteca do Google Drive</h3>
          <p className="text-muted text-xs leading-relaxed">
            Conecte sua conta Google para abrir diretamente sua pasta{' '}
            <span className="font-mono text-[var(--accent)]">1brYlxtl2NxI0C2Ac3R0PfsjyqdVTX7ol</span>, revisar lotes de
            10 projetos com correção automática e gravar o relatório{' '}
            <span className="font-mono">LOG_REVISAO_CORRECOES.txt</span> + cópias corrigidas na 2ª biblioteca (
            <span className="font-mono">{REVIEWED_ROOT_FOLDER_NAME}</span>).
          </p>
        </div>

        {error && (
          <div className="max-w-md mx-auto p-2.5 rounded border border-[var(--danger)] text-[var(--danger)] text-xs">
            {error}
          </div>
        )}

        <div className="pt-1">
          <GoogleSignInButton
            onClick={() => void handleConnect()}
            loading={connecting}
            label="Conectar com o Google Drive"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Top Quick Locations */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleOpenPinnedUserFolder}
          className={`px-2.5 py-1.5 rounded border text-[11px] font-medium flex items-center gap-1.5 ${
            currentCrumb.id === DEFAULT_USER_DRIVE_FOLDER_ID
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'border-[var(--accent)]/50 bg-[var(--accent-soft)]/40 text-[var(--accent)] hover:bg-[var(--accent-soft)]'
          }`}
          title={`Abrir pasta vinculada (${DEFAULT_USER_DRIVE_FOLDER_ID})`}
        >
          <FolderKanban className="w-3.5 h-3.5" /> Pasta Principal (Drive)
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveSearch('');
            setSearchInput('');
            setCrumbs([{ id: null, name: 'Meu Drive' }]);
          }}
          className={`px-2.5 py-1.5 rounded border text-[11px] font-medium flex items-center gap-1.5 ${
            crumbs.length === 1 && !currentCrumb.sharedWithMe
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
          }`}
        >
          <Folder className="w-3.5 h-3.5" /> Meu Drive
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveSearch('');
            setSearchInput('');
            setCrumbs([{ id: null, name: 'Compartilhados comigo', sharedWithMe: true }]);
          }}
          className={`px-2.5 py-1.5 rounded border text-[11px] font-medium flex items-center gap-1.5 ${
            currentCrumb.sharedWithMe
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
          }`}
        >
          <Share2 className="w-3.5 h-3.5" /> Compartilhados
        </button>

        <button
          type="button"
          onClick={() => void handleOpenReviewedFolder()}
          className="px-2.5 py-1.5 rounded border border-[var(--success)]/40 text-[var(--success)] hover:bg-[var(--success)]/10 text-[11px] font-medium flex items-center gap-1.5"
        >
          <BadgeCheck className="w-3.5 h-3.5" /> Pasta Revisados
        </button>

        <button
          type="button"
          onClick={() => void loadFolder(currentCrumb, activeSearch)}
          className="p-1.5 rounded border border-hairline surface-elevated text-muted hover:text-[var(--text-primary)] ml-auto"
          title="Atualizar lista"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Automated 10-Project Batch Review + Log Banner */}
      <div className="p-3 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)]/25 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="font-semibold text-xs flex items-center gap-1.5">
            <ClipboardCheck className="w-4 h-4 text-[var(--accent)]" />
            Revisão Automática em Lote (10 Projetos) + Log de Correções
          </div>
          <div className="text-[11px] text-muted">
            Escolhe até 10 projetos da pasta atual (ou da Pasta Principal), valida contra a chapa{' '}
            <span className="font-mono">
              {sheetConfig.widthMm}×{sheetConfig.heightMm}mm
            </span>
            , corrige contornos/duplicatas e gera o arquivo <span className="font-mono">LOG_REVISAO_CORRECOES.txt</span>.
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={batchRunning}
            onClick={() => void handleRunBatchReview10()}
            className="px-3 py-1.5 rounded-md btn-accent text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {batchRunning ? 'Revisando lote...' : 'Revisar 10 Projetos + Gerar Log'}
          </button>
        </div>
      </div>

      {batchRunning && batchStatusMsg && (
        <div className="p-2.5 rounded-lg border border-[var(--accent)]/40 surface-elevated text-xs flex items-center gap-2">
          <RefreshCw className="w-3.5 h-3.5 text-[var(--accent)] animate-spin shrink-0" />
          <span>{batchStatusMsg}</span>
        </div>
      )}

      {batchUploadSuccessMsg && (
        <div className="p-2.5 rounded-lg border border-[var(--success)]/50 bg-[var(--success)]/10 text-[var(--success)] text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{batchUploadSuccessMsg}</span>
        </div>
      )}

      {/* Batch Review Results Panel */}
      {batchResults && (
        <div className="rounded-xl border border-hairline surface-panel overflow-hidden space-y-0">
          <div className="px-3.5 py-2.5 border-b border-hairline surface-elevated flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="font-semibold text-xs flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
                Resultado da Revisão ({batchResults.length} projetos) · {batchTargetFolderName}
              </div>
              <div className="text-[11px] text-muted font-mono">
                {batchResults.filter((r) => r.status === 'aprovado').length} aprovados ·{' '}
                {batchResults.filter((r) => r.status === 'corrigido').length} corrigidos ·{' '}
                {batchResults.filter((r) => r.status === 'atencao').length} atenção ·{' '}
                {batchResults.filter((r) => r.status === 'erro').length} erro(s)
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleDownloadLogTxt}
                className="px-2.5 py-1 rounded border border-hairline surface-panel hover:border-[var(--accent)] text-[11px] font-medium flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" /> Baixar Log (.txt)
              </button>
              <button
                type="button"
                onClick={() => setConfirmBatchUploadOpen(true)}
                className="px-2.5 py-1 rounded btn-accent text-[11px] font-semibold flex items-center gap-1"
              >
                <HardDriveUpload className="w-3.5 h-3.5" /> Salvar Revisados + Log no Drive
              </button>
              <button
                type="button"
                onClick={() => setBatchResults(null)}
                className="px-2 py-1 rounded text-[11px] text-muted hover:text-[var(--text-primary)]"
              >
                Fechar
              </button>
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto divide-y divide-[var(--border-hairline)]">
            {batchResults.map((r) => (
              <div
                key={r.driveFileId}
                className="px-3.5 py-2 flex items-start justify-between gap-3 hover:bg-white/[0.02]"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium truncate">{r.fileName}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
                        r.status === 'aprovado'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : r.status === 'corrigido'
                          ? 'bg-blue-500/15 text-blue-300'
                          : r.status === 'atencao'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-red-500/15 text-red-400'
                      }`}
                    >
                      {r.status}
                    </span>
                    {r.fixedCount > 0 && (
                      <span className="text-[10px] text-blue-300 font-mono flex items-center gap-0.5">
                        <Wrench className="w-2.5 h-2.5" /> {r.fixedCount} correção(ões)
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-muted">{r.summary}</div>
                  <div className="text-[10px] font-mono text-subtle">
                    Pasta: {r.relativeFolderPath} · {r.panelCount} peça(s) · {r.sheetCount} chapa(s)
                  </div>
                </div>
                {r.correctedSvgContent && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenDriveFile({
                        fileName: `${r.fileName.replace(/\.(svg|dxf|json)$/i, '')}_revisado.svg`,
                        fileExt: 'svg',
                        content: r.correctedSvgContent!,
                        driveFileId: r.driveFileId,
                      })
                    }
                    className="px-2 py-1 rounded border border-hairline surface-elevated hover:border-[var(--accent)] text-[11px] shrink-0"
                  >
                    Abrir no Editor
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Paste Folder URL + File Search */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="flex gap-1.5">
          <input
            type="text"
            value={folderUrlInput}
            onChange={(e) => setFolderUrlInput(e.target.value)}
            placeholder="Colar link ou ID de pasta do Drive..."
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded border border-hairline surface-elevated text-xs"
          />
          <button
            type="button"
            onClick={handleOpenFolderUrl}
            className="px-2.5 py-1.5 rounded border border-hairline surface-panel hover:border-[var(--accent)] text-[11px] font-medium flex items-center gap-1 shrink-0"
          >
            <FolderInput className="w-3.5 h-3.5" /> Abrir Pasta
          </button>
        </div>

        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            setActiveSearch(searchInput.trim());
          }}
        >
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Buscar .svg / .dxf nesta pasta..."
              className="w-full pl-8 pr-2.5 py-1.5 rounded border border-hairline surface-elevated text-xs"
            />
          </div>
          <button
            type="submit"
            className="px-2.5 py-1.5 rounded btn-accent text-[11px] font-medium shrink-0"
          >
            Buscar
          </button>
        </form>
      </div>

      {/* Breadcrumbs */}
      <div className="flex items-center gap-1.5 text-[11px] text-muted flex-wrap">
        {crumbs.length > 1 && (
          <button
            type="button"
            onClick={() => setCrumbs((prev) => prev.slice(0, -1))}
            className="p-1 rounded hover:bg-white/10 text-[var(--text-primary)]"
            title="Voltar pasta"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
        )}
        {crumbs.map((c, idx) => (
          <React.Fragment key={`${c.id ?? 'root'}-${idx}`}>
            {idx > 0 && <span className="text-subtle">/</span>}
            <button
              type="button"
              onClick={() => setCrumbs((prev) => prev.slice(0, idx + 1))}
              className={idx === crumbs.length - 1 ? 'font-semibold text-[var(--text-primary)]' : 'hover:underline'}
            >
              {c.name}
            </button>
          </React.Fragment>
        ))}
        {activeSearch && (
          <span className="ml-2 px-2 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)]">
            Filtro: &ldquo;{activeSearch}&rdquo;{' '}
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setActiveSearch('');
              }}
              className="ml-1 underline"
            >
              limpar
            </button>
          </span>
        )}
      </div>

      {error && (
        <div className="p-2.5 rounded border border-[var(--danger)] text-[var(--danger)] flex items-center justify-between gap-2">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void handleConnect()}
            className="px-2 py-1 rounded border border-[var(--danger)] text-[11px] shrink-0"
          >
            Reconectar
          </button>
        </div>
      )}

      {/* Loading Skeletons */}
      {loading ? (
        <div className="space-y-2 py-2">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-11 rounded-lg surface-elevated animate-pulse border border-hairline" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="py-10 text-center text-muted border border-dashed border-hairline rounded-lg space-y-1">
          <Folder className="w-6 h-6 mx-auto opacity-50" />
          <div>Nenhuma pasta ou arquivo SVG/DXF encontrado aqui</div>
          <div className="text-[11px] text-subtle">
            Clique em &ldquo;Pasta Principal (Drive)&rdquo; acima ou cole o link de uma pasta do Google Drive.
          </div>
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-hairline)] border border-hairline rounded-lg overflow-hidden">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-3 px-3.5 py-2.5 surface-elevated hover:bg-white/[0.03]"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {item.isFolder ? (
                  <Folder className="w-4 h-4 text-[#f59e0b] shrink-0" />
                ) : (
                  <FileCode2 className="w-4 h-4 text-[#3b82f6] shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="font-medium truncate">{item.name}</div>
                  <div className="text-[10px] text-muted font-mono truncate">
                    {item.isFolder
                      ? 'Pasta'
                      : `${item.fileExt.toUpperCase()}${
                          item.size ? ` · ${(Number(item.size) / 1024).toFixed(1)} KB` : ''
                        }`}
                    {item.description ? ` · ${item.description}` : ''}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {item.webViewLink && (
                  <a
                    href={item.webViewLink}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1.5 rounded text-muted hover:text-[var(--text-primary)]"
                    title="Abrir no Google Drive"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                {item.isFolder ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSearch('');
                      setSearchInput('');
                      setCrumbs((prev) => [...prev, { id: item.id, name: item.name }]);
                    }}
                    className="px-2.5 py-1 rounded border border-hairline surface-panel hover:border-[var(--accent)] font-medium"
                  >
                    Abrir Pasta
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={downloadingId === item.id}
                    onClick={() => void handleDownloadAndLoad(item)}
                    className="px-2.5 py-1 rounded btn-accent font-medium flex items-center gap-1 disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {downloadingId === item.id ? 'Baixando...' : 'Abrir & Validar'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pagination for hundreds of files */}
      {nextPageToken && (
        <div className="text-center pt-1">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void loadFolder(currentCrumb, activeSearch, nextPageToken, true)}
            className="px-4 py-1.5 rounded border border-hairline surface-elevated hover:border-[var(--accent)] font-medium"
          >
            {loadingMore ? 'Carregando mais arquivos...' : 'Carregar mais arquivos (próximos 100)'}
          </button>
        </div>
      )}

      {/* Explicit Confirmation Modal before Writing Batch Revised Files & Log to Google Drive */}
      {confirmBatchUploadOpen && batchResults && (
        <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-xl border border-hairline surface-panel shadow-2xl p-5 space-y-4 text-xs">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-[var(--accent)] shrink-0 mt-0.5" />
              <div>
                <h3 className="font-display font-semibold text-sm">
                  Salvar projetos corrigidos + Log no Google Drive?
                </h3>
                <p className="text-muted mt-1 leading-relaxed">
                  Seus arquivos originais nunca serão alterados. O Cut And Grave gravará as cópias corrigidas (.svg) e o
                  relatório <span className="font-mono">LOG_REVISAO_CORRECOES.txt</span> em{' '}
                  <span className="font-mono">{REVIEWED_ROOT_FOLDER_NAME}</span> e tentará incluir o arquivo de log na
                  pasta de origem.
                </p>
              </div>
            </div>

            <div className="p-3 rounded-lg border border-hairline surface-elevated space-y-1.5 font-mono text-[11px]">
              <div>
                • Cópias corrigidas:{' '}
                {batchResults.filter((r) => r.correctedSvgContent && r.status !== 'erro').length} arquivo(s) SVG
              </div>
              <div>• Log legível (.txt) + Relatório técnico (.json)</div>
              <div className="text-muted truncate">• Pasta analisada: {batchTargetFolderName}</div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={batchUploading}
                onClick={() => setConfirmBatchUploadOpen(false)}
                className="px-3.5 py-1.5 rounded-md border border-hairline text-muted hover:text-[var(--text-primary)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={batchUploading}
                onClick={() => void handleConfirmUploadBatchToDrive()}
                className="px-3.5 py-1.5 rounded-md btn-accent font-semibold disabled:opacity-50"
              >
                {batchUploading ? 'Gravando no Drive...' : 'Confirmar e Gravar no Drive'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
