import React, { useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  BadgeCheck,
  Cloud,
  FolderOpen,
  HardDrive,
  HardDriveUpload,
  LogOut,
  Plus,
  Save,
  Search,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CatalogCategory,
  CutLayerConfig,
  MachineProfile,
  MaterialPreset,
  SavedLaserProject,
  SheetConfig,
} from '../types/cad';
import { REVIEWED_ROOT_FOLDER_NAME } from '../lib/googleDrive';
import {
  BatchReviewedItemReport,
  GoogleDriveLibraryTab,
  GoogleSignInButton,
} from './GoogleDriveLibraryTab';

const CATALOG_CATEGORIES: CatalogCategory[] = [
  'Caixas & Embalagens',
  'Decoração & Luminárias',
  'Organizadores',
  'Personalizados & Brindes',
  'Peças Técnicas',
  'Gabaritos & Calibração',
];

interface LibraryModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  driveAccessToken: string | null;
  projectName: string;
  sheetCount: number;
  localProjects: SavedLaserProject[];
  cloudProjects: SavedLaserProject[];
  cloudLoading: boolean;
  cloudError: string | null;
  materials: MaterialPreset[];
  activeMaterial: MaterialPreset;
  activeMachine: MachineProfile;
  layers: CutLayerConfig[];
  sheetConfig: SheetConfig;
  criticalIssuesCount: number;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onDriveTokenExpired: () => void;
  onSaveLocal: () => void;
  onSaveCloud: () => Promise<void>;
  onCatalogReviewed: (meta: {
    category: CatalogCategory;
    tags: string[];
    reviewNotes: string;
    storage: 'local' | 'cloud';
  }) => Promise<void>;
  onUploadReviewedToDrive: (meta: {
    category: CatalogCategory;
    tags: string[];
    reviewNotes: string;
  }) => Promise<void>;
  onOpenDriveFile: (params: {
    fileName: string;
    fileExt: 'svg' | 'dxf' | 'json';
    content: string;
    driveFileId: string;
  }) => void;
  onBatchCatalogReviewed?: (items: BatchReviewedItemReport[]) => void;
  onLogDriveActivity?: (action: string, summary: string, details?: string) => void;
  onLoadProject: (proj: SavedLaserProject) => void;
  onDeleteProject: (proj: SavedLaserProject) => Promise<void>;
  onImportEditableJson: (rawJson: string) => void;
  onImportLacFile?: (buffer: ArrayBuffer, fileName: string) => Promise<void>;
  onSaveCustomMaterial: (mat: MaterialPreset) => void;
}

export const LibraryModal: React.FC<LibraryModalProps> = ({
  open,
  onClose,
  user,
  driveAccessToken,
  projectName,
  sheetCount,
  localProjects,
  cloudProjects,
  cloudLoading,
  cloudError,
  materials,
  activeMaterial,
  activeMachine,
  layers,
  sheetConfig,
  criticalIssuesCount,
  onSignIn,
  onSignOut,
  onDriveTokenExpired,
  onSaveLocal,
  onSaveCloud,
  onCatalogReviewed,
  onUploadReviewedToDrive,
  onOpenDriveFile,
  onBatchCatalogReviewed,
  onLogDriveActivity,
  onLoadProject,
  onDeleteProject,
  onImportEditableJson,
  onImportLacFile,
  onSaveCustomMaterial,
}) => {
  const [tab, setTab] = useState<'drive' | 'reviewed' | 'projects' | 'materials'>('drive');
  const [savingCloud, setSavingCloud] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCatFilter, setCatalogCatFilter] = useState<string>('Todas');
  const [reviewCategory, setReviewCategory] = useState<CatalogCategory>('Caixas & Embalagens');
  const [reviewTags, setReviewTags] = useState('MDF 3mm, Testado TC20');
  const [reviewNotes, setReviewNotes] = useState('Encaixes conferidos e prontos para corte.');
  const [catalogSaving, setCatalogSaving] = useState(false);
  const [confirmDriveUploadOpen, setConfirmDriveUploadOpen] = useState(false);
  const [driveUploadError, setDriveUploadError] = useState<string | null>(null);

  const [newMat, setNewMat] = useState({
    name: `${activeMaterial.name} (Calibrado)`,
    thicknessMm: activeMaterial.thicknessMm,
    kerfMm: activeMaterial.kerfMm,
    cutSpeedMmMin: activeMaterial.cutSpeedMmMin,
    cutPowerPct: activeMaterial.cutPowerPct,
    cutPasses: activeMaterial.cutPasses,
    zStepMm: activeMaterial.zStepMm,
    sheetCostPerM2: activeMaterial.sheetCostPerM2,
  });
  const jsonFileRef = useRef<HTMLInputElement>(null);

  const allProjects = useMemo(() => [...cloudProjects, ...localProjects], [cloudProjects, localProjects]);

  const reviewedProjects = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return allProjects.filter((p) => {
      if (p.catalogStatus !== 'reviewed') return false;
      if (catalogCatFilter !== 'Todas' && p.category !== catalogCatFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.materialName.toLowerCase().includes(q) ||
        (p.tags ?? []).some((t) => t.toLowerCase().includes(q)) ||
        (p.reviewNotes ?? '').toLowerCase().includes(q)
      );
    });
  }, [allProjects, catalogSearch, catalogCatFilter]);

  const draftProjects = useMemo(
    () => allProjects.filter((p) => p.catalogStatus !== 'reviewed'),
    [allProjects]
  );

  if (!open) return null;

  const parsedTags = reviewTags
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 8);

  const safeBaseName =
    (projectName || 'projeto')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'projeto';

  const plannedDriveFiles = [
    ...(sheetCount > 1
      ? Array.from({ length: sheetCount }).map((_, i) => `${safeBaseName}_revisado_chapa${i + 1}.svg`)
      : [`${safeBaseName}_revisado.svg`]),
    `${safeBaseName}_revisado.lasercraft.json`,
  ];

  const plannedDrivePath = `${REVIEWED_ROOT_FOLDER_NAME} / ${reviewCategory} / ${activeMaterial.name} (${activeMaterial.thicknessMm}mm)`;

  const handleJsonUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!f.name.toLowerCase().endsWith('.json') && onImportLacFile) {
      const buf = await f.arrayBuffer();
      await onImportLacFile(buf, f.name);
      onClose();
      return;
    }
    const text = await f.text();
    onImportEditableJson(text);
    onClose();
  };

  const handleApproveAndCatalog = async (storage: 'local' | 'cloud') => {
    setCatalogSaving(true);
    try {
      await onCatalogReviewed({
        category: reviewCategory,
        tags: parsedTags,
        reviewNotes: reviewNotes.trim(),
        storage,
      });
    } finally {
      setCatalogSaving(false);
    }
  };

  const handleConfirmDriveUpload = async () => {
    setDriveUploadError(null);
    setCatalogSaving(true);
    try {
      await onUploadReviewedToDrive({
        category: reviewCategory,
        tags: parsedTags,
        reviewNotes: reviewNotes.trim(),
      });
      setConfirmDriveUploadOpen(false);
    } catch (err) {
      setDriveUploadError(err instanceof Error ? err.message : 'Erro ao enviar arquivos ao Google Drive.');
    } finally {
      setCatalogSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-4xl rounded-xl border border-hairline surface-panel shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-hairline">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-display font-semibold text-base">Biblioteca, Google Drive & Catálogo Revisado</h2>
            <div className="flex gap-1 p-0.5 rounded-lg surface-elevated border border-hairline text-xs">
              <button
                type="button"
                onClick={() => setTab('drive')}
                className={`px-2.5 py-1 rounded flex items-center gap-1 ${
                  tab === 'drive' ? 'btn-accent font-medium' : 'text-muted'
                }`}
              >
                Google Drive
              </button>
              <button
                type="button"
                onClick={() => setTab('reviewed')}
                className={`px-2.5 py-1 rounded flex items-center gap-1 ${
                  tab === 'reviewed' ? 'btn-accent font-medium' : 'text-muted'
                }`}
              >
                <BadgeCheck className="w-3.5 h-3.5" />
                Revisados ({allProjects.filter((p) => p.catalogStatus === 'reviewed').length})
              </button>
              <button
                type="button"
                onClick={() => setTab('projects')}
                className={`px-2.5 py-1 rounded ${tab === 'projects' ? 'btn-accent font-medium' : 'text-muted'}`}
              >
                Rascunhos ({draftProjects.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('materials')}
                className={`px-2.5 py-1 rounded ${tab === 'materials' ? 'btn-accent font-medium' : 'text-muted'}`}
              >
                Materiais ({materials.length})
              </button>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-muted hover:text-[var(--text-primary)]">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Cloud & Google Drive Auth Status Bar */}
        <div className="px-5 py-2.5 border-b border-hairline surface-elevated flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <Cloud className="w-4 h-4 text-[var(--accent)]" />
            {user ? (
              <span>
                Conta Google conectada · <strong>{user.displayName || user.email}</strong>
                {driveAccessToken ? ' · Google Drive ativo' : ' · Reconecte para abrir pastas do Drive'}
              </span>
            ) : (
              <span className="text-muted">
                Modo Local ativo. Conecte com o Google para acessar seu Google Drive e sincronizar na nuvem.
              </span>
            )}
          </div>
          {user ? (
            <div className="flex items-center gap-2">
              {!driveAccessToken && (
                <GoogleSignInButton onClick={() => void onSignIn()} label="Ativar Google Drive" />
              )}
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="px-2.5 py-1.5 rounded border border-hairline text-muted hover:text-[var(--text-primary)] flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" /> Sair
              </button>
            </div>
          ) : (
            <GoogleSignInButton onClick={() => void onSignIn()} label="Entrar com o Google" />
          )}
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {cloudError && (
            <div className="p-2.5 rounded border border-[var(--danger)] text-[var(--danger)]">{cloudError}</div>
          )}

          {/* TAB 0: GOOGLE DRIVE EXPLORER */}
          {tab === 'drive' && (
            <GoogleDriveLibraryTab
              driveAccessToken={driveAccessToken}
              activeMaterial={activeMaterial}
              activeMachine={activeMachine}
              layers={layers}
              sheetConfig={sheetConfig}
              onConnectGoogleDrive={onSignIn}
              onTokenExpired={onDriveTokenExpired}
              onOpenDriveFile={(file) => {
                onOpenDriveFile(file);
                onClose();
              }}
              onBatchCatalogReviewed={onBatchCatalogReviewed}
              onLogDriveActivity={onLogDriveActivity}
            />
          )}

          {/* TAB 1: REVIEWED & CATALOGED SECOND LIBRARY */}
          {tab === 'reviewed' && (
            <div className="space-y-4">
              {/* Approve & Catalog Current Project Card */}
              <div className="p-3.5 rounded-lg border border-hairline surface-elevated space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold flex items-center gap-1.5">
                    <BadgeCheck className="w-4 h-4 text-[var(--success)]" />
                    Aprovar e Catalogar Projeto Atual na 2ª Biblioteca (Revisados)
                  </div>
                  {criticalIssuesCount > 0 ? (
                    <span className="text-[11px] text-[var(--warning)] font-medium">
                      {criticalIssuesCount} alerta(s) pendente(s) no Validador
                    </span>
                  ) : (
                    <span className="text-[11px] text-[var(--success)] font-medium">
                      0 erros críticos detectados
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <span className="block text-[10px] text-subtle mb-0.5">Categoria (Subpasta)</span>
                    <select
                      value={reviewCategory}
                      onChange={(e) => setReviewCategory(e.target.value as CatalogCategory)}
                      className="w-full px-2 py-1.5 rounded border border-hairline surface-panel text-xs"
                    >
                      {CATALOG_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <span className="block text-[10px] text-subtle mb-0.5">Tags (separadas por vírgula)</span>
                    <input
                      type="text"
                      value={reviewTags}
                      onChange={(e) => setReviewTags(e.target.value)}
                      className="w-full px-2 py-1.5 rounded border border-hairline surface-panel text-xs"
                    />
                  </div>
                  <div>
                    <span className="block text-[10px] text-subtle mb-0.5">Nota de Revisão</span>
                    <input
                      type="text"
                      value={reviewNotes}
                      onChange={(e) => setReviewNotes(e.target.value)}
                      className="w-full px-2 py-1.5 rounded border border-hairline surface-panel text-xs"
                    />
                  </div>
                </div>

                <div className="text-[10px] font-mono text-muted">
                  Destino no Google Drive: {plannedDrivePath}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={catalogSaving}
                    onClick={() => void handleApproveAndCatalog('local')}
                    className="px-3 py-1.5 rounded border border-hairline surface-panel hover:border-[var(--accent)] font-medium flex items-center gap-1.5"
                  >
                    <HardDrive className="w-3.5 h-3.5" />
                    Catalogar Localmente
                  </button>
                  <button
                    type="button"
                    disabled={!user || catalogSaving}
                    onClick={() => void handleApproveAndCatalog('cloud')}
                    className="px-3 py-1.5 rounded border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent-soft)] font-medium flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <BadgeCheck className="w-3.5 h-3.5" />
                    Catalogar no Firebase
                  </button>
                  <button
                    type="button"
                    disabled={!driveAccessToken || catalogSaving}
                    onClick={() => {
                      setDriveUploadError(null);
                      setConfirmDriveUploadOpen(true);
                    }}
                    className="px-3 py-1.5 rounded btn-accent font-medium flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <HardDriveUpload className="w-3.5 h-3.5" />
                    Salvar na 2ª Biblioteca do Google Drive
                  </button>
                </div>
              </div>

              {/* Search & Category Filter */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Buscar projeto revisado por nome, material ou tag..."
                    className="w-full pl-8 pr-3 py-1.5 rounded border border-hairline surface-elevated text-xs"
                  />
                </div>
                <select
                  value={catalogCatFilter}
                  onChange={(e) => setCatalogCatFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded border border-hairline surface-elevated text-xs"
                >
                  <option value="Todas">Todas as categorias</option>
                  {CATALOG_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              {/* Reviewed Catalog List */}
              {reviewedProjects.length === 0 ? (
                <div className="py-10 text-center text-muted border border-dashed border-hairline rounded-lg space-y-1">
                  <BadgeCheck className="w-6 h-6 mx-auto opacity-50" />
                  <div>Nenhum projeto catalogado ainda</div>
                  <div className="text-[11px] text-subtle">
                    Abra um projeto do Google Drive, corrija eventuais erros e clique acima para catalogá-lo na sua 2ª biblioteca revisada.
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)] border border-hairline rounded-lg overflow-hidden">
                  {reviewedProjects.map((proj) => (
                    <div
                      key={`${proj.storage}-${proj.id}`}
                      className="flex items-start justify-between gap-3 px-3.5 py-3 surface-elevated hover:bg-white/[0.03]"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold truncate">{proj.name}</span>
                          {proj.category && (
                            <span className="px-2 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] text-[10px] font-medium">
                              {proj.category}
                            </span>
                          )}
                          <span className="text-[10px] text-[var(--success)] font-medium">Revisado</span>
                        </div>
                        <div className="text-[11px] text-muted font-mono tabular-nums">
                          {proj.storage === 'cloud' ? 'Firebase' : 'Local'} · {proj.materialName} ·{' '}
                          {proj.thicknessMm}mm · Kerf {proj.kerfMm}mm
                          {proj.sheetCount ? ` · ${proj.sheetCount} chapa(s)` : ''}
                        </div>
                        {proj.reviewNotes && (
                          <div className="text-[11px] text-subtle">{proj.reviewNotes}</div>
                        )}
                        {proj.tags && proj.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {proj.tags.map((tg) => (
                              <span
                                key={tg}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-hairline text-[10px] text-muted"
                              >
                                <Tag className="w-2.5 h-2.5" />
                                {tg}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onLoadProject(proj);
                            onClose();
                          }}
                          className="px-2.5 py-1 rounded border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent-soft)] font-medium"
                        >
                          Abrir
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteProject(proj)}
                          className="p-1.5 rounded text-muted hover:text-[var(--danger)]"
                          title="Excluir"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: DRAFT / RAW PROJECTS */}
          {tab === 'projects' && (
            <>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onSaveLocal}
                  className="px-3 py-2 rounded-md border border-hairline surface-elevated hover:border-[var(--accent)] font-medium flex items-center gap-1.5"
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  Salvar Rascunho Local
                </button>
                <button
                  type="button"
                  disabled={!user || savingCloud}
                  onClick={async () => {
                    setSavingCloud(true);
                    try {
                      await onSaveCloud();
                    } finally {
                      setSavingCloud(false);
                    }
                  }}
                  className="px-3 py-2 rounded-md btn-accent font-medium flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingCloud ? 'Salvando na nuvem...' : 'Salvar na Nuvem (Firebase)'}
                </button>
                <input
                  ref={jsonFileRef}
                  type="file"
                  accept=".svg,.dxf,.lbrn,.lbrn2,.xcs,.pdf,.ai,.eps,.3mf,.stl,.obj,.lac,.gcode,.nc,.gc,.tap,.zip,.json"
                  onChange={(e) => void handleJsonUpload(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => jsonFileRef.current?.click()}
                  className="px-3 py-2 rounded-md border border-hairline text-muted hover:text-[var(--text-primary)] flex items-center gap-1.5 ml-auto"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Abrir Projeto Externo
                </button>
              </div>

              {cloudLoading ? (
                <div className="py-8 text-center text-muted">Carregando projetos da nuvem...</div>
              ) : draftProjects.length === 0 ? (
                <div className="py-10 text-center text-muted border border-dashed border-hairline rounded-lg space-y-1">
                  <FolderOpen className="w-6 h-6 mx-auto opacity-50" />
                  <div>Nenhum rascunho salvo ainda</div>
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)] border border-hairline rounded-lg overflow-hidden">
                  {draftProjects.map((proj) => (
                    <div
                      key={`${proj.storage}-${proj.id}`}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 surface-elevated hover:bg-white/[0.03]"
                    >
                      <div className="min-w-0">
                        <div className="font-medium truncate">{proj.name}</div>
                        <div className="text-[11px] text-muted font-mono tabular-nums mt-0.5">
                          {proj.storage === 'cloud' ? 'Nuvem Firebase' : 'Local'} · {proj.materialName} ·{' '}
                          {proj.thicknessMm}mm · Kerf {proj.kerfMm}mm
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onLoadProject(proj);
                            onClose();
                          }}
                          className="px-2.5 py-1 rounded border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent-soft)] font-medium"
                        >
                          Carregar
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteProject(proj)}
                          className="p-1.5 rounded text-muted hover:text-[var(--danger)]"
                          title="Excluir projeto"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* TAB 3: MATERIALS */}
          {tab === 'materials' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-lg border border-hairline surface-elevated space-y-3">
                <div className="font-medium">Novo Perfil de Material & Kerf Calibrado</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="col-span-2">
                    <span className="block text-[10px] text-subtle mb-0.5">Nome do Material</span>
                    <input
                      type="text"
                      value={newMat.name}
                      onChange={(e) => setNewMat((m) => ({ ...m, name: e.target.value }))}
                      className="w-full px-2 py-1.5 rounded border border-hairline surface-panel text-xs"
                    />
                  </div>
                  <div>
                    <span className="block text-[10px] text-subtle mb-0.5">Espessura (mm)</span>
                    <input
                      type="number"
                      step={0.1}
                      value={newMat.thicknessMm}
                      onChange={(e) => setNewMat((m) => ({ ...m, thicknessMm: Number(e.target.value) || 3 }))}
                      className="w-full px-2 py-1.5 rounded border border-hairline surface-panel font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <span className="block text-[10px] text-subtle mb-0.5">Kerf Real (mm)</span>
                    <input
                      type="number"
                      step={0.01}
                      value={newMat.kerfMm}
                      onChange={(e) => setNewMat((m) => ({ ...m, kerfMm: Number(e.target.value) || 0.12 }))}
                      className="w-full px-2 py-1.5 rounded border border-hairline surface-panel font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <span className="block text-[10px] text-subtle mb-0.5">Vel. Corte (mm/min)</span>
                    <input
                      type="number"
                      value={newMat.cutSpeedMmMin}
                      onChange={(e) => setNewMat((m) => ({ ...m, cutSpeedMmMin: Number(e.target.value) || 300 }))}
                      className="w-full px-2 py-1.5 rounded border border-hairline surface-panel font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <span className="block text-[10px] text-subtle mb-0.5">Potência (%)</span>
                    <input
                      type="number"
                      value={newMat.cutPowerPct}
                      onChange={(e) => setNewMat((m) => ({ ...m, cutPowerPct: Number(e.target.value) || 95 }))}
                      className="w-full px-2 py-1.5 rounded border border-hairline surface-panel font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <span className="block text-[10px] text-subtle mb-0.5">Passes / Z-Step</span>
                    <div className="flex gap-1">
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={newMat.cutPasses}
                        onChange={(e) => setNewMat((m) => ({ ...m, cutPasses: Number(e.target.value) || 1 }))}
                        className="w-1/2 px-1.5 py-1.5 rounded border border-hairline surface-panel font-mono tabular-nums"
                      />
                      <input
                        type="number"
                        step={0.5}
                        value={newMat.zStepMm}
                        onChange={(e) => setNewMat((m) => ({ ...m, zStepMm: Number(e.target.value) || 0 }))}
                        className="w-1/2 px-1.5 py-1.5 rounded border border-hairline surface-panel font-mono tabular-nums"
                      />
                    </div>
                  </div>
                  <div>
                    <span className="block text-[10px] text-subtle mb-0.5">Custo R$/m²</span>
                    <input
                      type="number"
                      value={newMat.sheetCostPerM2}
                      onChange={(e) => setNewMat((m) => ({ ...m, sheetCostPerM2: Number(e.target.value) || 35 }))}
                      className="w-full px-2 py-1.5 rounded border border-hairline surface-panel font-mono tabular-nums"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSaveCustomMaterial({
                      ...activeMaterial,
                      id: `custom-mat-${Date.now()}`,
                      name: newMat.name.trim() || 'Material Personalizado',
                      category: 'custom',
                      thicknessMm: newMat.thicknessMm,
                      kerfMm: newMat.kerfMm,
                      cutSpeedMmMin: newMat.cutSpeedMmMin,
                      cutPowerPct: newMat.cutPowerPct,
                      cutPasses: newMat.cutPasses,
                      zStepMm: newMat.zStepMm,
                      sheetCostPerM2: newMat.sheetCostPerM2,
                      isCustom: true,
                    });
                  }}
                  className="px-3 py-1.5 rounded btn-accent font-medium flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> Salvar Perfil de Material
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mandatory Explicit Confirmation Dialog before Creating/Updating Files in Google Drive */}
      {confirmDriveUploadOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-xl border border-hairline surface-panel shadow-2xl p-5 space-y-4 text-xs">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-[var(--accent)] shrink-0 mt-0.5" />
              <div>
                <h3 className="font-display font-semibold text-sm">
                  Confirmar envio para o Google Drive?
                </h3>
                <p className="text-muted mt-1 leading-relaxed">
                  O Cut And Grave criará (ou atualizará, se já existir) {plannedDriveFiles.length} arquivo(s) revisado(s) na sua segunda biblioteca organizada do Google Drive. Seus arquivos originais não serão modificados.
                </p>
              </div>
            </div>

            <div className="p-3 rounded-lg border border-hairline surface-elevated space-y-2">
              <div>
                <div className="text-[10px] text-subtle">Pasta de destino no Google Drive</div>
                <div className="font-mono text-[11px] font-medium mt-0.5">{plannedDrivePath}</div>
              </div>
              <div>
                <div className="text-[10px] text-subtle">Arquivos a gravar ({plannedDriveFiles.length})</div>
                <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-muted">
                  {plannedDriveFiles.map((f) => (
                    <li key={f}>• {f}</li>
                  ))}
                </ul>
              </div>
            </div>

            {driveUploadError && (
              <div className="p-2.5 rounded border border-[var(--danger)] text-[var(--danger)]">
                {driveUploadError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={catalogSaving}
                onClick={() => setConfirmDriveUploadOpen(false)}
                className="px-3.5 py-1.5 rounded-md border border-hairline text-muted hover:text-[var(--text-primary)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={catalogSaving}
                onClick={() => void handleConfirmDriveUpload()}
                className="px-3.5 py-1.5 rounded-md btn-accent font-medium disabled:opacity-50"
              >
                {catalogSaving ? 'Enviando ao Drive...' : 'Confirmar envio ao Google Drive'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
