import React, { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Layers, Send, Upload } from 'lucide-react';
import {
  CadPanel,
  LayerRole,
  MachineProfile,
  MaterialPreset,
  PhotoDitheringAlgorithm,
} from '../types/cad';
import { processImageToNormalizedArtwork } from '../engine/artworkEngine';
import {
  computeOptimalPhotoRecipe,
  generateWoodSamplePhotoDataUrl,
  PhotoOptimizationAnalysis,
} from '../engine/photoEngraveOptimizer';
import { vectorizeImageElement, VectorizeOptions, VectorizeResult } from '../engine/vectorizer';
import { PhotoEngraveAnalyzerCard, PhotoTuningValues } from './PhotoEngraveAnalyzerCard';

interface VectorizerPanelProps {
  material: MaterialPreset;
  machine: MachineProfile;
  onApplyVectorPanel: (panel: CadPanel, name: string) => void;
  onApplyEngraveLayerParams?: (speedMmMin: number, powerPct: number, overscanMm?: number) => void;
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

export const VectorizerPanel: React.FC<VectorizerPanelProps> = ({
  material,
  machine,
  onApplyVectorPanel,
  onApplyEngraveLayerParams,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState('Foto / Emblema');
  const [outputMode, setOutputMode] = useState<'photo' | 'vector'>('photo');
  const [analysis, setAnalysis] = useState<PhotoOptimizationAnalysis | null>(null);
  const [optimizedForKey, setOptimizedForKey] = useState<string | undefined>(undefined);
  const [scanlineDensity, setScanlineDensity] = useState(145);
  const [woodPresetId, setWoodPresetId] = useState<PhotoTuningValues['woodPresetId']>('auto-wood');
  const [opts, setOpts] = useState<VectorizeOptions>({
    threshold: 130,
    invert: false,
    simplifyToleranceMm: 0.35,
    minAreaPx: 14,
    targetWidthMm: 100,
    role: 'engrave',
    ditheringMode: 'jarvis',
    contrast: 18,
    brightness: 0,
    gamma: 1.12,
    sharpen: 34,
    dotGainCompPct: 40,
    localDetailPct: 42,
  });
  const [result, setResult] = useState<VectorizeResult | null>(null);
  const [busy, setBusy] = useState(false);

  const runTrace = async (img: HTMLImageElement, nextOpts: VectorizeOptions) => {
    setBusy(true);
    try {
      const res = await vectorizeImageElement(img, {
        ...nextOpts,
        material,
      });
      setResult(res);
    } finally {
      setBusy(false);
    }
  };

  const runAutoOptimize = (img: HTMLImageElement) => {
    const opt = computeOptimalPhotoRecipe(img, material, machine);
    setAnalysis(opt);
    setOptimizedForKey(opt.materialKey);
    setScanlineDensity(opt.recipe.scanlineDensity);
    setWoodPresetId('auto-wood');
    const nextOpts: VectorizeOptions = {
      ...opts,
      threshold: opt.recipe.threshold,
      invert: opt.recipe.invert,
      ditheringMode: opt.recipe.dithering,
      contrast: opt.recipe.contrast,
      brightness: opt.recipe.brightness,
      gamma: opt.recipe.gamma,
      sharpen: opt.recipe.sharpen,
      dotGainCompPct: opt.recipe.dotGainCompPct,
      localDetailPct: opt.recipe.localDetailPct,
    };
    setOpts(nextOpts);
    void runTrace(img, nextOpts);
  };

  const loadDataUrl = (url: string, label: string, preferMode: 'photo' | 'vector' = 'photo') => {
    setSourceUrl(url);
    setFileName(label);
    setOutputMode(preferMode);
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      const opt = computeOptimalPhotoRecipe(img, material, machine);
      setAnalysis(opt);
      setOptimizedForKey(opt.materialKey);
      setScanlineDensity(opt.recipe.scanlineDensity);
      setWoodPresetId('auto-wood');
      const nextOpts: VectorizeOptions = {
        ...opts,
        role: preferMode === 'vector' ? 'cut' : 'engrave',
        threshold: opt.recipe.threshold,
        invert: opt.recipe.invert,
        ditheringMode: opt.recipe.dithering,
        contrast: opt.recipe.contrast,
        brightness: opt.recipe.brightness,
        gamma: opt.recipe.gamma,
        sharpen: opt.recipe.sharpen,
        dotGainCompPct: opt.recipe.dotGainCompPct,
        localDetailPct: opt.recipe.localDetailPct,
      };
      setOpts(nextOpts);
      void runTrace(img, nextOpts);
    };
    img.src = url;
  };

  useEffect(() => {
    if (imgRef.current) {
      const timer = window.setTimeout(() => {
        if (imgRef.current) void runTrace(imgRef.current, opts);
      }, 90);
      return () => clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts, material.id]);

  // Refresh diagnostic summary if user switches material/machine while an image is loaded
  useEffect(() => {
    if (imgRef.current) {
      setAnalysis(computeOptimalPhotoRecipe(imgRef.current, material, machine));
    }
  }, [material, machine]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        loadDataUrl(reader.result, file.name.replace(/\.[^.]+$/, ''), 'photo');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSendToBed = async () => {
    if (!result || !imgRef.current) return;
    if (outputMode === 'vector') {
      onApplyVectorPanel({ ...result.panel, label: fileName }, fileName);
      return;
    }

    // Build a standalone calibrated photo engraving panel with serpentine laser scanlines
    setBusy(true);
    try {
      const processed = await processImageToNormalizedArtwork(imgRef.current, {
        mode: 'photo-scanline',
        threshold: opts.threshold,
        invert: opts.invert,
        scanlineDensity,
        contrast: opts.contrast ?? 18,
        brightness: opts.brightness ?? 0,
        gamma: opts.gamma ?? 1.1,
        sharpen: opts.sharpen ?? 32,
        dithering: opts.ditheringMode === 'none' ? 'jarvis' : opts.ditheringMode,
        dotGainCompPct: opts.dotGainCompPct,
        localDetailPct: opts.localDetailPct,
        woodPresetId,
        material,
      });

      const targetW = Math.max(15, opts.targetWidthMm);
      const targetH = Number((targetW / Math.max(0.15, processed.aspectRatio)).toFixed(2));
      const layerId =
        opts.role === 'cut' ? 'layer-cut' : opts.role === 'score' ? 'layer-score' : 'layer-engrave';

      const photoPanel: CadPanel = {
        id: `panel-photo-${Date.now()}`,
        label: fileName,
        widthMm: Number(targetW.toFixed(2)),
        heightMm: targetH,
        nestedX: 18,
        nestedY: 18,
        paths: processed.normalizedPaths.map((np, idx) => ({
          id: `photo-line-${idx}`,
          layerId,
          role: opts.role,
          closed: np.closed,
          source: 'artwork',
          label: fileName,
          points: np.points.map((pt) => ({
            x: Number((pt.x * targetW).toFixed(3)),
            y: Number((pt.y * targetH).toFixed(3)),
          })),
        })),
        transform3D: {
          position: [0, material.thicknessMm / 2, 0],
          rotation: [-Math.PI / 2, 0, 0],
          explodeVector: [0, 0, 0],
        },
      };
      onApplyVectorPanel(photoPanel, fileName);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col h-full overflow-y-auto p-3.5 space-y-3.5 text-xs">
      <div className="space-y-1">
        <h3 className="font-display font-semibold text-sm">Foto Inteligente & Vetorizador</h3>
        <p className="text-muted leading-relaxed">
          Envie uma foto ou desenho para calibrar automaticamente o melhor contraste, nitidez e retícula para{' '}
          <strong className="text-[var(--text-primary)]">{material.name}</strong> no laser{' '}
          <strong className="text-[var(--text-primary)]">{machine.laserPowerWatts}W</strong>.
        </p>
      </div>

      {/* Upload buttons */}
      <input ref={fileRef} type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
      <div className="space-y-1.5">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex-1 py-2 px-3 rounded-md btn-accent font-medium flex items-center justify-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            Carregar Foto / Imagem
          </button>
          <button
            type="button"
            onClick={() => loadDataUrl(createSampleLogoDataUrl(), 'Engrenagem Amostra', 'vector')}
            className="py-2 px-2.5 rounded-md border border-hairline text-muted hover:text-[var(--text-primary)] whitespace-nowrap"
          >
            Logo Demo
          </button>
        </div>
        <button
          type="button"
          onClick={() =>
            loadDataUrl(generateWoodSamplePhotoDataUrl(320, 240), 'Foto Teste Madeira', 'photo')
          }
          className="w-full py-1.5 px-2.5 rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 font-medium text-[11px]"
        >
          Carregar Foto Teste p/ Madeira
        </button>
      </div>

      {/* Mode Switcher: Photo Engraving vs Vector Cut Contour */}
      {sourceUrl && result ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md surface-elevated border border-hairline">
            <button
              type="button"
              onClick={() => {
                setOutputMode('photo');
                setOpts((o) => ({ ...o, role: 'engrave' }));
              }}
              className={`py-1.5 px-2 rounded text-[11px] font-medium transition-colors ${
                outputMode === 'photo' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              Gravação de Foto (Raster)
            </button>
            <button
              type="button"
              onClick={() => setOutputMode('vector')}
              className={`py-1.5 px-2 rounded text-[11px] font-medium transition-colors ${
                outputMode === 'vector' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              Contorno Vetorial ({result.pathCount})
            </button>
          </div>

          {outputMode === 'photo' ? (
            <PhotoEngraveAnalyzerCard
              material={material}
              machine={machine}
              sourceDataUrl={sourceUrl}
              laserPreviewDataUrl={result.ditherDataUrl}
              materialPreviewDataUrl={result.materialPreviewDataUrl}
              analysis={analysis}
              afterBins32={result.afterBins32}
              optimizedForKey={optimizedForKey}
              busy={busy}
              showScanlineDensity
              physicalHeightMm={
                imgRef.current
                  ? opts.targetWidthMm / Math.max(0.15, imgRef.current.naturalWidth / Math.max(1, imgRef.current.naturalHeight))
                  : opts.targetWidthMm * 0.75
              }
              values={{
                contrast: opts.contrast ?? 18,
                brightness: opts.brightness ?? 0,
                gamma: opts.gamma ?? 1.12,
                sharpen: opts.sharpen ?? 34,
                threshold: opts.threshold,
                invert: opts.invert,
                dithering:
                  opts.ditheringMode === 'none'
                    ? 'jarvis'
                    : (opts.ditheringMode as PhotoDitheringAlgorithm),
                scanlineDensity,
                dotGainCompPct: opts.dotGainCompPct ?? 40,
                localDetailPct: opts.localDetailPct ?? 42,
                woodPresetId,
              }}
              onChangeValues={(patch: Partial<PhotoTuningValues>) => {
                if (patch.scanlineDensity !== undefined) {
                  setScanlineDensity(patch.scanlineDensity);
                }
                if (patch.woodPresetId !== undefined) {
                  setWoodPresetId(patch.woodPresetId);
                }
                setOpts((o) => ({
                  ...o,
                  contrast: patch.contrast ?? o.contrast,
                  brightness: patch.brightness ?? o.brightness,
                  gamma: patch.gamma ?? o.gamma,
                  sharpen: patch.sharpen ?? o.sharpen,
                  threshold: patch.threshold ?? o.threshold,
                  invert: patch.invert ?? o.invert,
                  ditheringMode: patch.dithering ?? o.ditheringMode,
                  dotGainCompPct: patch.dotGainCompPct ?? o.dotGainCompPct,
                  localDetailPct: patch.localDetailPct ?? o.localDetailPct,
                }));
              }}
              onAutoOptimize={() => {
                if (imgRef.current) runAutoOptimize(imgRef.current);
              }}
              onApplyEngraveLayerParams={onApplyEngraveLayerParams}
            />
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-[11px] text-muted">
                <span>Contornos extraídos: {result.pathCount}</span>
                <span className="font-mono tabular-nums">{busy ? 'Traçando...' : `${result.nodeCount} nós`}</span>
              </div>
              <div className="rounded-lg border border-hairline surface-elevated p-2 flex items-center justify-center h-44 overflow-hidden">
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
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-muted">Limiar de Contorno</span>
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
            </div>
          )}

          {/* Dimensions & Target Layer */}
          <div className="space-y-2.5 pt-2 border-t border-hairline">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="block text-[10px] text-subtle mb-1">Largura Final (mm)</span>
                <input
                  type="number"
                  min={10}
                  max={440}
                  value={opts.targetWidthMm}
                  onChange={(e) =>
                    setOpts((o) => ({
                      ...o,
                      targetWidthMm: Math.max(10, Math.min(440, Number(e.target.value) || 80)),
                    }))
                  }
                  className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums"
                />
              </div>
              <div>
                <span className="block text-[10px] text-subtle mb-1">
                  {outputMode === 'vector' ? 'Despeckle (px²)' : 'Altura Estimada (mm)'}
                </span>
                {outputMode === 'vector' ? (
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={opts.minAreaPx}
                    onChange={(e) =>
                      setOpts((o) => ({ ...o, minAreaPx: Math.max(1, Number(e.target.value) || 10) }))
                    }
                    className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums"
                  />
                ) : (
                  <div className="px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-muted">
                    {result.panel.heightMm.toFixed(1)} mm
                  </div>
                )}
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
                <option value="engrave">C01 · Gravação</option>
                <option value="cut">C00 · Corte Principal</option>
                <option value="score">C02 · Marcação</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSendToBed()}
            className="w-full py-2 px-3 rounded-md btn-accent font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
          >
            <Send className="w-3.5 h-3.5" />
            {outputMode === 'photo'
              ? `Enviar Foto Otimizada para Mesa (${result.panel.widthMm.toFixed(0)}×${result.panel.heightMm.toFixed(0)} mm)`
              : `Enviar Vetor para Mesa (${result.panel.widthMm.toFixed(0)}×${result.panel.heightMm.toFixed(0)} mm)`}
          </button>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-hairline p-6 text-center text-muted space-y-1.5">
          <ImageIcon className="w-6 h-6 mx-auto opacity-50" />
          <div>Nenhuma foto ou imagem carregada</div>
          <div className="text-[11px] text-subtle">
            Ao carregar uma foto, o sistema analisa o histograma e escolhe automaticamente o melhor contraste,
            retícula e potência para <strong>{material.name}</strong>.
          </div>
        </div>
      )}
    </div>
  );
};
