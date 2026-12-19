import React, { useRef, useState } from 'react';
import { Camera, ClipboardPaste, ImagePlus, Trash2, Ruler, Loader2 } from 'lucide-react';
import { ProjectReferenceContext } from '../types/cad';
import { compressReferencePhotoFile } from '../engine/hybridImportAiEngine';

interface ProjectReferenceBriefCardProps {
  value: ProjectReferenceContext;
  onChange: (next: ProjectReferenceContext) => void;
  detectedThicknessMm?: number | null;
  currentMaterialThicknessMm?: number;
  compact?: boolean;
}

export const ProjectReferenceBriefCard: React.FC<ProjectReferenceBriefCardProps> = ({
  value,
  onChange,
  detectedThicknessMm,
  currentMaterialThicknessMm,
  compact = false,
}) => {
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [compressing, setCompressing] = useState(false);
  const [photoErr, setPhotoErr] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const ingestImageFile = async (file: File | Blob, fileName?: string) => {
    setPhotoErr(null);
    setCompressing(true);
    try {
      const compressed = await compressReferencePhotoFile(file, 1024, 0.82);
      onChange({
        ...value,
        referencePhotoDataUrl: compressed.dataUrl,
        referencePhotoName: fileName || 'foto-referencia.jpg',
      });
    } catch (err) {
      setPhotoErr(err instanceof Error ? err.message : 'Não foi possível carregar a imagem.');
    } finally {
      setCompressing(false);
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) {
          e.preventDefault();
          void ingestImageFile(blob, 'imagem-colada.jpg');
          return;
        }
      }
    }
  };

  const parseOptionalNum = (raw: string): number | null => {
    const cleaned = raw.replace(',', '.').trim();
    if (!cleaned) return null;
    const n = parseFloat(cleaned);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  return (
    <div
      onPaste={handlePaste}
      className="rounded-xl border p-3.5 space-y-3"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-hairline)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <Camera className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
          <span>Referência do Projeto Pronto</span>
        </div>
        <span className="text-[10.5px] text-muted flex items-center gap-1">
          <ClipboardPaste className="w-3 h-3" />
          Ctrl+V aceita foto
        </span>
      </div>

      {/* Reference Photo Upload / Preview */}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void ingestImageFile(f, f.name);
        }}
      />

      {value.referencePhotoDataUrl ? (
        <div
          className="relative rounded-lg border overflow-hidden"
          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'rgba(2, 6, 23, 0.55)' }}
        >
          <img
            src={value.referencePhotoDataUrl}
            alt="Foto de referência do projeto pronto"
            className={`w-full object-contain ${compact ? 'max-h-32' : 'max-h-44'}`}
          />
          <div
            className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-t text-[10.5px]"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-panel)' }}
          >
            <span className="truncate text-muted font-mono">
              {value.referencePhotoName || 'foto-referencia.jpg'}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="px-2 py-0.5 rounded border text-[10.5px] text-muted hover:text-[var(--text-primary)]"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                Trocar
              </button>
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...value,
                    referencePhotoDataUrl: undefined,
                    referencePhotoName: undefined,
                  })
                }
                className="p-1 rounded border text-rose-300 hover:bg-rose-500/15"
                style={{ borderColor: 'var(--border-hairline)' }}
                title="Remover foto de referência"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f && f.type.startsWith('image/')) void ingestImageFile(f, f.name);
          }}
          onClick={() => photoInputRef.current?.click()}
          className={`rounded-lg border border-dashed px-3 py-3 text-center cursor-pointer transition-colors ${
            dragOver
              ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
              : 'border-[var(--border-hairline)] hover:border-[var(--accent)]'
          }`}
        >
          {compressing ? (
            <div className="flex items-center justify-center gap-2 text-[11px] text-muted py-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
              <span>Otimizando foto para envio rápido...</span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1">
              <ImagePlus className="w-4 h-4 text-[var(--accent)]" />
              <div className="text-[11px] font-medium">
                Anexar foto do projeto pronto (arraste, clique ou cole Ctrl+V)
              </div>
              <div className="text-[10px] text-muted">
                A IA compara a foto pronta com cada peça 2D para validar encaixes e montagem 3D
              </div>
            </div>
          )}
        </div>
      )}

      {photoErr && (
        <div className="text-[11px] text-rose-300">{photoErr}</div>
      )}

      {/* Description / Purpose */}
      <label className="block space-y-1">
        <span className="text-[11px] text-muted font-medium">
          O que é este projeto e para que serve?
        </span>
        <input
          type="text"
          value={value.description}
          onChange={(e) => onChange({ ...value, description: e.target.value })}
          placeholder="Ex.: Porta-temperos com tampa articulada, caixa de presente, luminária..."
          className="w-full rounded-lg border px-2.5 py-1.5 text-xs bg-transparent"
          style={{ borderColor: 'var(--border-hairline)' }}
        />
      </label>

      {/* Caliper Thickness + Target Dimensions */}
      <div className={`grid gap-2.5 ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
        <label className="block space-y-1">
          <span className="text-[11px] text-muted font-medium flex items-center gap-1">
            <Ruler className="w-3 h-3 text-[var(--accent)]" />
            Espessura real no paquímetro (mm)
          </span>
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              min={1}
              max={25}
              step={0.05}
              value={value.caliperThicknessMm ?? ''}
              onChange={(e) =>
                onChange({ ...value, caliperThicknessMm: parseOptionalNum(e.target.value) })
              }
              placeholder={
                detectedThicknessMm
                  ? `${detectedThicknessMm.toFixed(2)}`
                  : currentMaterialThicknessMm
                    ? `${currentMaterialThicknessMm.toFixed(2)}`
                    : '3.00'
              }
              className="w-full rounded-lg border px-2.5 py-1.5 text-xs font-mono tabular-nums bg-transparent"
              style={{ borderColor: 'var(--border-hairline)' }}
            />
            {currentMaterialThicknessMm && value.caliperThicknessMm === null && (
              <button
                type="button"
                onClick={() =>
                  onChange({ ...value, caliperThicknessMm: currentMaterialThicknessMm })
                }
                className="px-2 py-1.5 rounded-lg border text-[10.5px] font-mono text-muted hover:text-[var(--text-primary)] shrink-0"
                style={{ borderColor: 'var(--border-hairline)' }}
                title="Preencher com a espessura atual do material"
              >
                {currentMaterialThicknessMm.toFixed(1)}mm
              </button>
            )}
          </div>
          <span className="text-[10px] text-muted block leading-tight">
            Furos e rasgos nunca ficam abaixo desta medida (sempre com folga segura).
          </span>
        </label>

        <div className="space-y-1">
          <span className="text-[11px] text-muted font-medium block">
            Dimensão final montada esperada (mm)
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            <input
              type="number"
              min={5}
              max={3000}
              step={1}
              value={value.targetWidthMm ?? ''}
              onChange={(e) =>
                onChange({ ...value, targetWidthMm: parseOptionalNum(e.target.value) })
              }
              placeholder="Larg."
              aria-label="Largura final esperada em mm"
              className="w-full rounded-lg border px-2 py-1.5 text-xs font-mono tabular-nums bg-transparent"
              style={{ borderColor: 'var(--border-hairline)' }}
            />
            <input
              type="number"
              min={5}
              max={3000}
              step={1}
              value={value.targetDepthMm ?? ''}
              onChange={(e) =>
                onChange({ ...value, targetDepthMm: parseOptionalNum(e.target.value) })
              }
              placeholder="Prof."
              aria-label="Profundidade final esperada em mm"
              className="w-full rounded-lg border px-2 py-1.5 text-xs font-mono tabular-nums bg-transparent"
              style={{ borderColor: 'var(--border-hairline)' }}
            />
            <input
              type="number"
              min={5}
              max={3000}
              step={1}
              value={value.targetHeightMm ?? ''}
              onChange={(e) =>
                onChange({ ...value, targetHeightMm: parseOptionalNum(e.target.value) })
              }
              placeholder="Alt."
              aria-label="Altura final esperada em mm"
              className="w-full rounded-lg border px-2 py-1.5 text-xs font-mono tabular-nums bg-transparent"
              style={{ borderColor: 'var(--border-hairline)' }}
            />
          </div>
          <span className="text-[10px] text-muted block leading-tight">
            Opcional: ajuda a IA detectar erros de escala (cm / pol / DPI).
          </span>
        </div>
      </div>

      {/* Extra Mechanical Notes */}
      <label className="block space-y-1">
        <span className="text-[11px] text-muted font-medium">
          Peças móveis, peso suportado ou observações de encaixe
        </span>
        <textarea
          rows={compact ? 2 : 2}
          value={value.mechanicalNotes}
          onChange={(e) => onChange({ ...value, mechanicalNotes: e.target.value })}
          placeholder="Ex.: Tampa deslizante precisa deslizar livre; vai suportar 2 kg; encaixe sem cola..."
          className="w-full rounded-lg border px-2.5 py-1.5 text-xs bg-transparent resize-none"
          style={{ borderColor: 'var(--border-hairline)' }}
        />
      </label>
    </div>
  );
};
