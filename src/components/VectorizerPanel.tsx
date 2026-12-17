import React, { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Layers, Send, Upload } from 'lucide-react';
import { CadPanel, LayerRole } from '../types/cad';
import { vectorizeImageElement, VectorizeOptions, VectorizeResult } from '../engine/vectorizer';

interface VectorizerPanelProps {
  onApplyVectorPanel: (panel: CadPanel, name: string) => void;
}

function createSampleLogoDataUrl(): string {
  const c = document.createElement('canvas');
  c.width = 260;
  c.height = 260;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 260, 260);
  ctx.fillStyle = '#111111';

  // Gear-like workshop emblem sample
  ctx.translate(130, 130);
  const teeth = 12;
  ctx.beginPath();
  for (let i = 0; i < teeth * 2; i++) {
    const r = i % 2 === 0 ? 96 : 78;
    const a = (i / (teeth * 2)) * Math.PI * 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, 42, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#111111';
  ctx.beginPath();
  ctx.moveTo(0, -24);
  ctx.lineTo(22, 16);
  ctx.lineTo(-22, 16);
  ctx.closePath();
  ctx.fill();

  return c.toDataURL('image/png');
}

export const VectorizerPanel: React.FC<VectorizerPanelProps> = ({ onApplyVectorPanel }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState('Emblema Vetorizado');
  const [previewMode, setPreviewMode] = useState<'vector' | 'dither'>('vector');
  const [opts, setOpts] = useState<VectorizeOptions>({
    threshold: 135,
    invert: false,
    simplifyToleranceMm: 0.35,
    minAreaPx: 14,
    targetWidthMm: 100,
    role: 'cut',
    ditheringMode: 'floyd-steinberg',
  });
  const [result, setResult] = useState<VectorizeResult | null>(null);
  const [busy, setBusy] = useState(false);

  const loadDataUrl = (url: string, label: string) => {
    setSourceUrl(url);
    setFileName(label);
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      void runTrace(img, opts);
    };
    img.src = url;
  };

  const runTrace = async (img: HTMLImageElement, nextOpts: VectorizeOptions) => {
    setBusy(true);
    try {
      const res = await vectorizeImageElement(img, nextOpts);
      setResult(res);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (imgRef.current) {
      const timer = window.setTimeout(() => {
        if (imgRef.current) void runTrace(imgRef.current, opts);
      }, 90);
      return () => clearTimeout(timer);
    }
  }, [opts]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        loadDataUrl(reader.result, file.name.replace(/\.[^.]+$/, ''));
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="flex flex-col h-full overflow-y-auto p-3.5 space-y-4 text-xs">
      <div className="space-y-1">
        <h3 className="font-display font-semibold text-sm">Vetorizador & Raster (LaserGRBL)</h3>
        <p className="text-muted leading-relaxed">
          Converta PNG, JPG ou WebP em vetores limpos (SVG/DXF/PDF/G-Code) com simplificação de nós e prévia
          Floyd-Steinberg para gravação.
        </p>
      </div>

      {/* Upload drop zone */}
      <input ref={fileRef} type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex-1 py-2 px-3 rounded-md btn-accent font-medium flex items-center justify-center gap-1.5"
        >
          <Upload className="w-3.5 h-3.5" />
          Carregar Imagem
        </button>
        <button
          type="button"
          onClick={() => loadDataUrl(createSampleLogoDataUrl(), 'Engrenagem Amostra')}
          className="py-2 px-2.5 rounded-md border border-hairline text-muted hover:text-[var(--text-primary)] whitespace-nowrap"
        >
          Testar Amostra
        </button>
      </div>

      {/* Preview box */}
      {sourceUrl && result ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex gap-1 p-0.5 rounded-md surface-elevated border border-hairline">
              <button
                type="button"
                onClick={() => setPreviewMode('vector')}
                className={`px-2 py-1 rounded text-[11px] ${
                  previewMode === 'vector' ? 'btn-accent font-medium' : 'text-muted'
                }`}
              >
                Vetor ({result.pathCount} caminhos)
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('dither')}
                className={`px-2 py-1 rounded text-[11px] ${
                  previewMode === 'dither' ? 'btn-accent font-medium' : 'text-muted'
                }`}
              >
                Raster Dither
              </button>
            </div>
            <span className="font-mono text-[11px] text-muted tabular-nums">
              {busy ? 'Traçando...' : `${result.nodeCount} nós`}
            </span>
          </div>

          <div className="rounded-lg border border-hairline surface-elevated p-2 flex items-center justify-center h-44 overflow-hidden">
            {previewMode === 'vector' ? (
              <svg
                viewBox={`-2 -2 ${result.panel.widthMm + 4} ${result.panel.heightMm + 4}`}
                className="w-full h-full"
              >
                {result.panel.paths.map((p) => (
                  <path
                    key={p.id}
                    d={
                      p.points
                        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x} ${pt.y}`)
                        .join(' ') + (p.closed ? ' Z' : '')
                    }
                    fill="none"
                    stroke={
                      opts.role === 'cut' ? '#ef4444' : opts.role === 'engrave' ? '#3b82f6' : '#10b981'
                    }
                    strokeWidth={Math.max(0.4, result.panel.widthMm * 0.008)}
                  />
                ))}
              </svg>
            ) : (
              <img
                src={result.ditherDataUrl}
                alt="Prévia Floyd-Steinberg para gravação laser"
                className="max-h-full max-w-full object-contain rounded"
              />
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-hairline p-6 text-center text-muted space-y-1.5">
          <ImageIcon className="w-6 h-6 mx-auto opacity-50" />
          <div>Nenhuma imagem carregada</div>
          <div className="text-[11px] text-subtle">Use “Carregar Imagem” ou “Testar Amostra” acima.</div>
        </div>
      )}

      {/* Trace parameters */}
      <div className="space-y-3 pt-2 border-t border-hairline">
        <div>
          <div className="flex justify-between mb-1">
            <span className="text-muted">Limiar de Contraste (Threshold)</span>
            <span className="font-mono tabular-nums">{opts.threshold}</span>
          </div>
          <input
            type="range"
            min={20}
            max={235}
            value={opts.threshold}
            onChange={(e) => setOpts((o) => ({ ...o, threshold: Number(e.target.value) }))}
            className="w-full accent-[var(--accent)]"
          />
        </div>

        <div>
          <div className="flex justify-between mb-1">
            <span className="text-muted">Simplificação de Nós (mm)</span>
            <span className="font-mono tabular-nums">{opts.simplifyToleranceMm.toFixed(2)} mm</span>
          </div>
          <input
            type="range"
            min={0.1}
            max={1.8}
            step={0.05}
            value={opts.simplifyToleranceMm}
            onChange={(e) => setOpts((o) => ({ ...o, simplifyToleranceMm: Number(e.target.value) }))}
            className="w-full accent-[var(--accent)]"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <span className="block text-[10px] text-subtle mb-1">Largura Final (mm)</span>
            <input
              type="number"
              min={10}
              max={440}
              value={opts.targetWidthMm}
              onChange={(e) =>
                setOpts((o) => ({ ...o, targetWidthMm: Math.max(10, Math.min(440, Number(e.target.value) || 80)) }))
              }
              className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums"
            />
          </div>
          <div>
            <span className="block text-[10px] text-subtle mb-1">Despeckle (px²)</span>
            <input
              type="number"
              min={1}
              max={200}
              value={opts.minAreaPx}
              onChange={(e) => setOpts((o) => ({ ...o, minAreaPx: Math.max(1, Number(e.target.value) || 10) }))}
              className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums"
            />
          </div>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-muted flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5" /> Camada Destino
          </span>
          <select
            value={opts.role}
            onChange={(e) => setOpts((o) => ({ ...o, role: e.target.value as LayerRole }))}
            className="px-2 py-1 rounded border border-hairline surface-elevated text-xs"
          >
            <option value="cut">C00 · Corte Principal</option>
            <option value="engrave">C01 · Gravação</option>
            <option value="score">C02 · Marcação</option>
          </select>
        </div>

        <label className="flex items-center justify-between cursor-pointer">
          <span className="text-muted">Inverter Claro / Escuro</span>
          <input
            type="checkbox"
            checked={opts.invert}
            onChange={(e) => setOpts((o) => ({ ...o, invert: e.target.checked }))}
            className="accent-[var(--accent)] w-4 h-4"
          />
        </label>
      </div>

      {result && (
        <button
          type="button"
          onClick={() => onApplyVectorPanel({ ...result.panel, label: fileName }, fileName)}
          className="w-full py-2 px-3 rounded-md btn-accent font-medium flex items-center justify-center gap-1.5"
        >
          <Send className="w-3.5 h-3.5" />
          Enviar Vetor para Mesa 2D/3D ({result.panel.widthMm.toFixed(0)}×{result.panel.heightMm.toFixed(0)} mm)
        </button>
      )}
    </div>
  );
};
