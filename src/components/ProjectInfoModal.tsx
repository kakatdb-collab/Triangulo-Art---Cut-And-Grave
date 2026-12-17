import React, { useState } from 'react';
import { Check, Edit3, FileText, Layers, Package, Wrench, X } from 'lucide-react';
import {
  CostAndTimeMetrics,
  MachineProfile,
  MaterialPreset,
  ProjectInfoMetadata,
  SheetConfig,
} from '../types/cad';

interface ProjectInfoModalProps {
  open: boolean;
  onClose: () => void;
  projectName: string;
  onChangeProjectName: (name: string) => void;
  info: ProjectInfoMetadata;
  onChangeInfo: (next: ProjectInfoMetadata) => void;
  material: MaterialPreset;
  machine: MachineProfile;
  sheetConfig: SheetConfig;
  metrics: CostAndTimeMetrics;
  panelLabels: string[];
  previewDataUrl?: string | null;
}

export const ProjectInfoModal: React.FC<ProjectInfoModalProps> = ({
  open,
  onClose,
  projectName,
  onChangeProjectName,
  info,
  onChangeInfo,
  material,
  machine,
  sheetConfig,
  metrics,
  panelLabels,
  previewDataUrl,
}) => {
  const [editing, setEditing] = useState(false);
  const [section, setSection] = useState<'info' | 'accessories' | 'profile'>('info');

  if (!open) return null;

  const mins = Math.floor(metrics.estimatedSeconds / 60);
  const secs = Math.round(metrics.estimatedSeconds % 60);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-4xl rounded-xl border border-hairline surface-panel shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Top Bar */}
        <div className="px-5 py-3 border-b border-hairline flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="text-sm font-semibold">Informações do projeto</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors ${
                editing
                  ? 'bg-emerald-500 text-slate-950 font-semibold'
                  : 'bg-[var(--accent)] text-slate-950 font-semibold hover:brightness-110'
              }`}
            >
              {editing ? <Check className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
              {editing ? 'Concluir edição' : 'Editar'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded hover:bg-white/10 text-muted hover:text-[var(--text-primary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Split Layout matching video */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Left Nav */}
          <nav className="w-48 shrink-0 border-r border-hairline p-3 space-y-1 text-xs">
            {(
              [
                { id: 'info', label: 'Informações do projeto', icon: FileText },
                { id: 'accessories', label: 'Peças e acessórios', icon: Package },
                { id: 'profile', label: 'Informações do perfil', icon: Wrench },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`w-full text-left px-2.5 py-2 rounded-md flex items-center gap-2 transition-colors ${
                    section === item.id
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                      : 'text-muted hover:text-[var(--text-primary)] hover:bg-white/5'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Main Content */}
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            {section === 'info' && (
              <>
                <div className="flex flex-col sm:flex-row gap-5 items-start">
                  <div className="w-full sm:w-64 h-44 rounded-lg border border-hairline bg-[#0f141d] overflow-hidden flex items-center justify-center shrink-0">
                    {previewDataUrl || info.coverDataUrl ? (
                      <img
                        src={previewDataUrl || info.coverDataUrl}
                        alt={projectName}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <div className="text-center text-xs text-muted p-4">
                        <Layers className="w-8 h-8 mx-auto mb-2 opacity-40" />
                        Prévia automática da chapa 2D
                      </div>
                    )}
                  </div>

                  <div className="flex-1 space-y-3 w-full">
                    {editing ? (
                      <>
                        <div>
                          <label className="block text-[10px] uppercase text-muted mb-1">
                            Nome do projeto
                          </label>
                          <input
                            type="text"
                            value={projectName}
                            onChange={(e) => onChangeProjectName(e.target.value)}
                            className="w-full px-3 py-1.5 rounded border border-hairline bg-[var(--bg-elevated)] text-sm font-semibold focus:outline-none focus:border-[var(--accent)]"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] uppercase text-muted mb-1">
                            Autor / Oficina
                          </label>
                          <input
                            type="text"
                            value={info.author}
                            onChange={(e) => onChangeInfo({ ...info, author: e.target.value })}
                            placeholder="Seu nome ou estúdio"
                            className="w-full px-3 py-1.5 rounded border border-hairline bg-[var(--bg-elevated)] text-xs focus:outline-none focus:border-[var(--accent)]"
                          />
                        </div>
                      </>
                    ) : (
                      <>
                        <h3 className="text-lg font-bold">{projectName}</h3>
                        <p className="text-xs text-muted">
                          Autor: <span className="text-[var(--text-primary)]">{info.author || 'Estúdio Cut And Grave'}</span>
                        </p>
                      </>
                    )}

                    <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                      <div className="p-2 rounded border border-hairline bg-[var(--bg-elevated)]">
                        <div className="text-muted text-[10px]">Material</div>
                        <div className="font-semibold truncate">{material.name}</div>
                      </div>
                      <div className="p-2 rounded border border-hairline bg-[var(--bg-elevated)]">
                        <div className="text-muted text-[10px]">Tempo est.</div>
                        <div className="font-mono font-semibold">
                          {mins}m {secs}s
                        </div>
                      </div>
                      <div className="p-2 rounded border border-hairline bg-[var(--bg-elevated)]">
                        <div className="text-muted text-[10px]">Peças / Chapas</div>
                        <div className="font-mono font-semibold">
                          {metrics.panelCount} / {metrics.sheetCount}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold">Descrição e instruções</div>
                  {editing ? (
                    <textarea
                      rows={5}
                      value={info.description}
                      onChange={(e) => onChangeInfo({ ...info, description: e.target.value })}
                      placeholder="Descreva o projeto, tipo de encaixe, cola recomendada, acabamento..."
                      className="w-full px-3 py-2 rounded border border-hairline bg-[var(--bg-elevated)] text-xs leading-relaxed focus:outline-none focus:border-[var(--accent)]"
                    />
                  ) : (
                    <div className="p-3.5 rounded-lg border border-hairline bg-[var(--bg-elevated)] text-xs leading-relaxed whitespace-pre-wrap text-muted">
                      {info.description ||
                        `Projeto pronto para corte e gravação a laser em ${material.name} (${material.thicknessMm} mm).\nCompensação de kerf configurada em ${material.kerfMm} mm para encaixe preciso.`}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold">Notas de montagem</div>
                  {editing ? (
                    <textarea
                      rows={3}
                      value={info.assemblyNotes}
                      onChange={(e) => onChangeInfo({ ...info, assemblyNotes: e.target.value })}
                      placeholder="Ex.: Encaixe as laterais primeiro, depois insira a tampa articulada..."
                      className="w-full px-3 py-2 rounded border border-hairline bg-[var(--bg-elevated)] text-xs focus:outline-none focus:border-[var(--accent)]"
                    />
                  ) : (
                    <div className="p-3 rounded-lg border border-hairline bg-[var(--bg-elevated)] text-xs text-muted whitespace-pre-wrap">
                      {info.assemblyNotes ||
                        'Monte a base e as laterais a seco antes de aplicar cola branca/cianoacrilato.'}
                    </div>
                  )}
                </div>
              </>
            )}

            {section === 'accessories' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold mb-2">
                    Peças no projeto ({panelLabels.length})
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {panelLabels.map((lbl, idx) => (
                      <div
                        key={idx}
                        className="px-2.5 py-1.5 rounded border border-hairline bg-[var(--bg-elevated)] text-xs truncate"
                      >
                        {idx + 1}. {lbl}
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <h3 className="text-sm font-semibold mb-1.5">Acessórios e insumos extras</h3>
                  {editing ? (
                    <textarea
                      rows={4}
                      value={info.accessories}
                      onChange={(e) => onChangeInfo({ ...info, accessories: e.target.value })}
                      placeholder="Ex.: Cola PVA, lixa 220, ímãs 6×2mm, verniz fosco..."
                      className="w-full px-3 py-2 rounded border border-hairline bg-[var(--bg-elevated)] text-xs focus:outline-none focus:border-[var(--accent)]"
                    />
                  ) : (
                    <div className="p-3 rounded-lg border border-hairline bg-[var(--bg-elevated)] text-xs text-muted whitespace-pre-wrap">
                      {info.accessories || 'Nenhum acessório adicional listado.'}
                    </div>
                  )}
                </div>
              </div>
            )}

            {section === 'profile' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-lg border border-hairline bg-[var(--bg-elevated)] space-y-1.5">
                  <div className="text-[11px] uppercase tracking-wider text-muted font-semibold">
                    Máquina e Laser
                  </div>
                  <div>Máquina: <strong>{machine.name}</strong></div>
                  <div>Módulo: <strong>{machine.moduleName} ({machine.laserPowerWatts}W)</strong></div>
                  <div>Área útil: <strong className="font-mono">{machine.bedWidthMm} × {machine.bedHeightMm} mm</strong></div>
                  <div>Pós-processador: <strong className="font-mono">{machine.postProcessor}</strong></div>
                </div>
                <div className="p-3.5 rounded-lg border border-hairline bg-[var(--bg-elevated)] space-y-1.5">
                  <div className="text-[11px] uppercase tracking-wider text-muted font-semibold">
                    Material e Chapa
                  </div>
                  <div>Material: <strong>{material.name}</strong></div>
                  <div>Espessura / Kerf: <strong className="font-mono">{material.thicknessMm} mm / {material.kerfMm} mm</strong></div>
                  <div>Chapa: <strong className="font-mono">{sheetConfig.widthMm} × {sheetConfig.heightMm} mm</strong></div>
                  <div>Aproveitamento: <strong className="font-mono">{metrics.sheetUtilizationPct.toFixed(1)}%</strong></div>
                  <div>Custo total estimado: <strong className="font-mono text-emerald-400">R$ {metrics.totalCostBRL.toFixed(2)}</strong></div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
