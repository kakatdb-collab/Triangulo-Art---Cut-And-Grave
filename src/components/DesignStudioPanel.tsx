import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
  Grid2x2,
  ImagePlus,
  Layers,
  LayoutGrid,
  Loader2,
  Plus,
  Route,
  Shuffle,
  Sparkles,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import {
  ArtworkImportMode,
  CadArtworkElement,
  CadPanel,
  CadTextElement,
  LayerRole,
  MachineProfile,
  MaterialPreset,
  PatternOverlayConfig,
  SheetConfig,
  TextFontStyle,
} from '../types/cad';
import {
  loadImageFromDataUrl,
  processImageToNormalizedArtwork,
  processSvgToNormalizedArtwork,
} from '../engine/artworkEngine';
import {
  computeOptimalPhotoRecipe,
  PhotoOptimizationAnalysis,
} from '../engine/photoEngraveOptimizer';
import { PhotoEngraveAnalyzerCard, PhotoTuningValues } from './PhotoEngraveAnalyzerCard';
import {
  buildPatternPreviewShapes,
  PATTERN_CATALOG,
  STANDALONE_PANEL_PRESETS,
  StandalonePanelPreset,
} from '../engine/patternEngine';
import { SHEET_SIZE_PRESETS } from '../engine/sheetEngine';

interface DesignStudioPanelProps {
  panels: CadPanel[];
  selectedPanelId: string | null;
  onSelectPanel: (id: string | null) => void;
  patternConfig: PatternOverlayConfig;
  onChangePatternConfig: (next: PatternOverlayConfig) => void;
  onOpenPatternPicker: () => void;
  textElements: CadTextElement[];
  selectedTextId: string | null;
  onSelectText: (id: string | null) => void;
  onAddText: () => void;
  onUpdateText: (id: string, patch: Partial<CadTextElement>) => void;
  onDeleteText: (id: string) => void;
  onDuplicateText: (id: string) => void;
  onCenterTextOnSelectedPanel: (id: string) => void;
  sheetConfig: SheetConfig;
  activeSheetIndex: number;
  sheetCount: number;
  machine: MachineProfile;
  material: MaterialPreset;
  onChangeSheetConfig: (next: SheetConfig) => void;
  onRepackSheets: () => void;
  onMovePanelToSheet: (panelId: string, sheetIndex: number) => void;
  onChangePanelGroupRole: (
    panelId: string,
    group: 'outer' | 'holes' | 'engrave',
    action: LayerRole | 'ignore'
  ) => void;
  onCreateStandalonePatternPanel?: (
    preset: StandalonePanelPreset,
    widthMm: number,
    heightMm: number,
    suggestedPatternId?: string
  ) => void;
  artworkElements: CadArtworkElement[];
  selectedArtworkId: string | null;
  onSelectArtwork: (id: string | null) => void;
  onAddArtwork: (art: CadArtworkElement) => void;
  onUpdateArtwork: (id: string, patch: Partial<CadArtworkElement>) => void;
  onDeleteArtwork: (id: string) => void;
  onCenterArtworkOnSelectedPanel: (id: string) => void;
  onApplyEngraveLayerParams?: (speedMmMin: number, powerPct: number, overscanMm?: number) => void;
}

export const DesignStudioPanel: React.FC<DesignStudioPanelProps> = ({
  panels,
  selectedPanelId,
  onSelectPanel,
  patternConfig,
  onChangePatternConfig,
  onOpenPatternPicker,
  textElements,
  selectedTextId,
  onSelectText,
  onAddText,
  onUpdateText,
  onDeleteText,
  onDuplicateText,
  onCenterTextOnSelectedPanel,
  sheetConfig,
  activeSheetIndex,
  sheetCount,
  machine,
  material,
  onChangeSheetConfig,
  onRepackSheets,
  onMovePanelToSheet,
  onChangePanelGroupRole,
  onCreateStandalonePatternPanel,
  artworkElements,
  selectedArtworkId,
  onSelectArtwork,
  onAddArtwork,
  onUpdateArtwork,
  onDeleteArtwork,
  onCenterArtworkOnSelectedPanel,
  onApplyEngraveLayerParams,
}) => {
  const [subTab, setSubTab] = useState<'patterns' | 'artwork' | 'texts' | 'routing'>('patterns');
  const artworkFileRef = useRef<HTMLInputElement>(null);
  const [importingArtwork, setImportingArtwork] = useState(false);
  const [artworkError, setArtworkError] = useState<string | null>(null);
  const [reprocessingId, setReprocessingId] = useState<string | null>(null);
  const [analysisByArtId, setAnalysisByArtId] = useState<Record<string, PhotoOptimizationAnalysis>>({});
  const [afterBinsByArtId, setAfterBinsByArtId] = useState<Record<string, number[]>>({});

  const activePattern = useMemo(
    () => PATTERN_CATALOG.find((p) => p.id === patternConfig.patternId) ?? PATTERN_CATALOG[0],
    [patternConfig.patternId]
  );

  const previewShapes = useMemo(
    () => buildPatternPreviewShapes(activePattern.id),
    [activePattern.id]
  );

  const selectedText = textElements.find((t) => t.id === selectedTextId) ?? null;
  const selectedArtwork = artworkElements.find((a) => a.id === selectedArtworkId) ?? null;

  // Keep photo histogram analysis fresh for the selected raster image whenever material or laser changes
  useEffect(() => {
    if (!selectedArtwork || selectedArtwork.sourceKind !== 'image' || !selectedArtwork.sourceDataUrl) {
      return;
    }
    const desiredKey = `${material.id}|${machine.id}|${machine.laserPowerWatts}|${machine.spotSizeMm}`;
    const existing = analysisByArtId[selectedArtwork.id];
    if (existing && existing.materialKey === desiredKey) return;

    let cancelled = false;
    loadImageFromDataUrl(selectedArtwork.sourceDataUrl)
      .then((img) => {
        if (cancelled) return;
        const analysis = computeOptimalPhotoRecipe(img, material, machine);
        setAnalysisByArtId((prev) => ({ ...prev, [selectedArtwork.id]: analysis }));
      })
      .catch(() => {
        // ignore transient decode error
      });
    return () => {
      cancelled = true;
    };
  }, [
    selectedArtwork?.id,
    selectedArtwork?.sourceKind,
    selectedArtwork?.sourceDataUrl,
    material,
    machine,
    analysisByArtId,
  ]);

  const handleUploadArtworkFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportingArtwork(true);
    setArtworkError(null);
    try {
      const targetPanel =
        panels.find((p) => p.id === selectedPanelId && (p.sheetIndex ?? 0) === activeSheetIndex) ??
        panels.find((p) => p.id === 'panel-lid' && (p.sheetIndex ?? 0) === activeSheetIndex) ??
        panels.find((p) => (p.sheetIndex ?? 0) === activeSheetIndex);

      const cleanName = file.name.replace(/\.[^/.]+$/, '').slice(0, 32) || 'Arte';
      const isSvg = file.name.toLowerCase().endsWith('.svg') || file.type === 'image/svg+xml';

      if (isSvg) {
        const svgText = await file.text();
        const processed = processSvgToNormalizedArtwork(svgText, file.name);
        const maxW = targetPanel ? Math.max(24, targetPanel.widthMm * 0.72) : 90;
        const maxH = targetPanel ? Math.max(24, targetPanel.heightMm * 0.72) : 90;
        let w = maxW;
        let h = w / processed.aspectRatio;
        if (h > maxH) {
          h = maxH;
          w = h * processed.aspectRatio;
        }
        const x = targetPanel ? targetPanel.nestedX + (targetPanel.widthMm - w) / 2 : 24;
        const y = targetPanel ? targetPanel.nestedY + (targetPanel.heightMm - h) / 2 : 24;

        const art: CadArtworkElement = {
          id: `art-${Date.now()}`,
          name: cleanName,
          sourceKind: 'svg',
          mode: 'svg-vector',
          role: 'engrave',
          x: Number(x.toFixed(1)),
          y: Number(y.toFixed(1)),
          widthMm: Number(w.toFixed(1)),
          heightMm: Number(h.toFixed(1)),
          aspectRatio: processed.aspectRatio,
          rotationDeg: 0,
          sheetIndex: targetPanel ? (targetPanel.sheetIndex ?? 0) : activeSheetIndex,
          attachedPanelId: targetPanel?.id,
          enabled: true,
          threshold: 145,
          invert: false,
          scanlineDensity: 68,
          previewDataUrl: processed.previewDataUrl,
          normalizedPaths: processed.normalizedPaths,
        };
        onAddArtwork(art);
        return;
      }

      // Raster image (Photo / Drawing: JPG, PNG, WebP) -> Automatic histogram + Material × Laser contrast optimization!
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Falha ao ler arquivo de imagem.'));
        reader.readAsDataURL(file);
      });

      const img = await loadImageFromDataUrl(dataUrl);
      const analysis = computeOptimalPhotoRecipe(img, material, machine);
      const rec = analysis.recipe;

      const defaultMode: Exclude<ArtworkImportMode, 'svg-vector'> = 'photo-scanline';
      const processed = await processImageToNormalizedArtwork(img, {
        mode: defaultMode,
        threshold: rec.threshold,
        invert: rec.invert,
        scanlineDensity: rec.scanlineDensity,
        contrast: rec.contrast,
        brightness: rec.brightness,
        gamma: rec.gamma,
        sharpen: rec.sharpen,
        dithering: rec.dithering,
        material,
      });

      const maxW = targetPanel ? Math.max(24, targetPanel.widthMm * 0.72) : 95;
      const maxH = targetPanel ? Math.max(24, targetPanel.heightMm * 0.72) : 95;
      let w = maxW;
      let h = w / processed.aspectRatio;
      if (h > maxH) {
        h = maxH;
        w = h * processed.aspectRatio;
      }
      const x = targetPanel ? targetPanel.nestedX + (targetPanel.widthMm - w) / 2 : 24;
      const y = targetPanel ? targetPanel.nestedY + (targetPanel.heightMm - h) / 2 : 24;

      const artId = `art-${Date.now()}`;
      setAnalysisByArtId((prev) => ({ ...prev, [artId]: analysis }));
      if (processed.afterBins32) {
        setAfterBinsByArtId((prev) => ({ ...prev, [artId]: processed.afterBins32! }));
      }

      const art: CadArtworkElement = {
        id: artId,
        name: cleanName,
        sourceKind: 'image',
        mode: defaultMode,
        role: 'engrave',
        x: Number(x.toFixed(1)),
        y: Number(y.toFixed(1)),
        widthMm: Number(w.toFixed(1)),
        heightMm: Number(h.toFixed(1)),
        aspectRatio: processed.aspectRatio,
        rotationDeg: 0,
        sheetIndex: targetPanel ? (targetPanel.sheetIndex ?? 0) : activeSheetIndex,
        attachedPanelId: targetPanel?.id,
        enabled: true,
        threshold: rec.threshold,
        invert: rec.invert,
        scanlineDensity: rec.scanlineDensity,
        contrast: rec.contrast,
        brightness: rec.brightness,
        gamma: rec.gamma,
        sharpen: rec.sharpen,
        dithering: rec.dithering,
        recommendedDpi: rec.recommendedDpi,
        recommendedSpeedMmMin: rec.recommendedSpeedMmMin,
        recommendedPowerPct: rec.recommendedPowerPct,
        analysisSummary: analysis.summary,
        optimizedForKey: analysis.materialKey,
        materialPreviewDataUrl: processed.materialPreviewDataUrl,
        previewDataUrl: processed.previewDataUrl,
        sourceDataUrl: dataUrl,
        normalizedPaths: processed.normalizedPaths,
      };
      onAddArtwork(art);
    } catch (err) {
      setArtworkError(err instanceof Error ? err.message : 'Erro ao processar imagem ou desenho.');
    } finally {
      setImportingArtwork(false);
    }
  };

  const handleReprocessImageArtwork = async (
    art: CadArtworkElement,
    overrides: Partial<
      Pick<
        CadArtworkElement,
        | 'mode'
        | 'threshold'
        | 'invert'
        | 'scanlineDensity'
        | 'role'
        | 'contrast'
        | 'brightness'
        | 'gamma'
        | 'sharpen'
        | 'dithering'
        | 'recommendedDpi'
        | 'recommendedSpeedMmMin'
        | 'recommendedPowerPct'
        | 'analysisSummary'
        | 'optimizedForKey'
      >
    >
  ) => {
    if (art.sourceKind !== 'image' || !art.sourceDataUrl) {
      onUpdateArtwork(art.id, overrides);
      return;
    }
    const nextMode = (overrides.mode ?? art.mode) as Exclude<ArtworkImportMode, 'svg-vector'>;
    const nextThreshold = overrides.threshold ?? art.threshold;
    const nextInvert = overrides.invert ?? art.invert;
    const nextDensity = overrides.scanlineDensity ?? art.scanlineDensity;
    const nextRole = overrides.role ?? art.role;
    const nextContrast = overrides.contrast ?? art.contrast ?? 18;
    const nextBrightness = overrides.brightness ?? art.brightness ?? 0;
    const nextGamma = overrides.gamma ?? art.gamma ?? 1.1;
    const nextSharpen = overrides.sharpen ?? art.sharpen ?? 32;
    const nextDithering = overrides.dithering ?? art.dithering ?? 'jarvis';

    setReprocessingId(art.id);
    try {
      const img = await loadImageFromDataUrl(art.sourceDataUrl);
      const processed = await processImageToNormalizedArtwork(img, {
        mode: nextMode,
        threshold: nextThreshold,
        invert: nextInvert,
        scanlineDensity: nextDensity,
        contrast: nextContrast,
        brightness: nextBrightness,
        gamma: nextGamma,
        sharpen: nextSharpen,
        dithering: nextDithering,
        material,
      });
      if (processed.afterBins32) {
        setAfterBinsByArtId((prev) => ({ ...prev, [art.id]: processed.afterBins32! }));
      }
      onUpdateArtwork(art.id, {
        ...overrides,
        mode: nextMode,
        threshold: nextThreshold,
        invert: nextInvert,
        scanlineDensity: nextDensity,
        role: nextRole,
        contrast: nextContrast,
        brightness: nextBrightness,
        gamma: nextGamma,
        sharpen: nextSharpen,
        dithering: nextDithering,
        previewDataUrl: processed.previewDataUrl,
        materialPreviewDataUrl: processed.materialPreviewDataUrl,
        normalizedPaths: processed.normalizedPaths,
      });
    } catch (err) {
      setArtworkError(err instanceof Error ? err.message : 'Erro ao reprocessar arte.');
    } finally {
      setReprocessingId(null);
    }
  };

  const handleAutoOptimizeArtwork = async (art: CadArtworkElement) => {
    if (art.sourceKind !== 'image' || !art.sourceDataUrl) return;
    setReprocessingId(art.id);
    try {
      const img = await loadImageFromDataUrl(art.sourceDataUrl);
      const analysis = computeOptimalPhotoRecipe(img, material, machine);
      setAnalysisByArtId((prev) => ({ ...prev, [art.id]: analysis }));
      const rec = analysis.recipe;
      await handleReprocessImageArtwork(art, {
        mode: 'photo-scanline',
        role: 'engrave',
        contrast: rec.contrast,
        brightness: rec.brightness,
        gamma: rec.gamma,
        sharpen: rec.sharpen,
        threshold: rec.threshold,
        invert: rec.invert,
        dithering: rec.dithering,
        scanlineDensity: rec.scanlineDensity,
        recommendedDpi: rec.recommendedDpi,
        recommendedSpeedMmMin: rec.recommendedSpeedMmMin,
        recommendedPowerPct: rec.recommendedPowerPct,
        analysisSummary: analysis.summary,
        optimizedForKey: analysis.materialKey,
      });
    } catch (err) {
      setArtworkError(err instanceof Error ? err.message : 'Erro ao analisar contraste da foto.');
      setReprocessingId(null);
    }
  };

  const toggleTargetPanel = (panelId: string) => {
    const exists = patternConfig.targetPanelIds.includes(panelId);
    const nextIds = exists
      ? patternConfig.targetPanelIds.filter((id) => id !== panelId)
      : [...patternConfig.targetPanelIds, panelId];
    onChangePatternConfig({
      ...patternConfig,
      enabled: nextIds.length > 0 ? true : patternConfig.enabled,
      targetPanelIds: nextIds,
    });
  };

  const handleSurpriseMe = () => {
    const pool = PATTERN_CATALOG.filter((p) => p.id !== patternConfig.patternId);
    const pick = pool[Math.floor(Math.random() * pool.length)] ?? PATTERN_CATALOG[0];
    const defaultTargets =
      patternConfig.targetPanelIds.length > 0
        ? patternConfig.targetPanelIds
        : panels.some((p) => p.id === 'panel-lid')
        ? ['panel-lid']
        : panels[0]
        ? [panels[0].id]
        : [];

    onChangePatternConfig({
      ...patternConfig,
      enabled: true,
      patternId: pick.id,
      targetPanelIds: defaultTargets,
      zoomPct: pick.defaultZoomPct,
      webMm: pick.defaultWebMm,
    });
  };

  return (
    <div className="flex flex-col h-full overflow-y-auto text-xs">
      {/* 4 Sub-tabs */}
      <div className="p-2 border-b border-hairline">
        <div className="grid grid-cols-4 gap-1 p-1 rounded-lg surface-elevated text-[11px]">
          <button
            type="button"
            onClick={() => setSubTab('patterns')}
            className={`py-1.5 px-1 rounded-md font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
              subTab === 'patterns' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
            }`}
          >
            <Grid2x2 className="w-3 h-3 shrink-0" />
            Padrões
          </button>
          <button
            type="button"
            onClick={() => setSubTab('artwork')}
            className={`py-1.5 px-1 rounded-md font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
              subTab === 'artwork' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
            }`}
          >
            <ImagePlus className="w-3 h-3 shrink-0" />
            Foto/Arte
            {artworkElements.length > 0 ? ` (${artworkElements.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('texts')}
            className={`py-1.5 px-1 rounded-md font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
              subTab === 'texts' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
            }`}
          >
            <Type className="w-3 h-3 shrink-0" />
            Textos
          </button>
          <button
            type="button"
            onClick={() => setSubTab('routing')}
            className={`py-1.5 px-1 rounded-md font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
              subTab === 'routing' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
            }`}
          >
            <Route className="w-3 h-3 shrink-0" />
            Chapas
          </button>
        </div>
      </div>

      {/* SUB-TAB 1: PATTERNS (Inspired by Screenshot 2) */}
      {subTab === 'patterns' && (
        <div className="p-3.5 space-y-4">
          {/* Live Pattern Preview Tile */}
          <div className="space-y-2">
            <div className="relative w-full aspect-[120/74] rounded-lg overflow-hidden bg-[#0b1220] border border-hairline">
              <svg viewBox="0 0 120 76" className="w-full h-full block">
                {previewShapes.map((sh, idx) =>
                  sh.closed && activePattern.styleKind !== 'lines' ? (
                    <path
                      key={idx}
                      d={sh.d}
                      fill="#4f8df9"
                      fillOpacity={patternConfig.enabled ? 0.92 : 0.42}
                      stroke="#0b1220"
                      strokeWidth="0.6"
                    />
                  ) : (
                    <path
                      key={idx}
                      d={sh.d}
                      fill="none"
                      stroke="#5897ff"
                      strokeOpacity={patternConfig.enabled ? 0.95 : 0.48}
                      strokeWidth="1.25"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )
                )}
              </svg>
              <button
                type="button"
                onClick={() => {
                  const defaultTargets =
                    patternConfig.targetPanelIds.length > 0
                      ? patternConfig.targetPanelIds
                      : panels.some((p) => p.id === 'panel-lid')
                      ? ['panel-lid']
                      : panels[0]
                      ? [panels[0].id]
                      : [];
                  onChangePatternConfig({
                    ...patternConfig,
                    enabled: !patternConfig.enabled,
                    targetPanelIds: defaultTargets,
                  });
                }}
                className={`absolute top-2 right-2 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                  patternConfig.enabled
                    ? 'bg-[#3b82f6] text-white'
                    : 'bg-black/75 text-slate-300 border border-white/15 hover:text-white'
                }`}
              >
                {patternConfig.enabled ? 'Ativo' : 'Ativar Padrão'}
              </button>
            </div>

            <div className="flex items-center justify-between">
              <span className="font-display font-semibold text-sm">{activePattern.name}</span>
              <span className="text-[10px] text-subtle">{activePattern.category}</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onOpenPatternPicker}
                className="py-1.5 px-2.5 rounded-md border border-[#3b82f6] text-[#60a5fa] hover:bg-[#3b82f6]/15 font-medium flex items-center justify-center gap-1.5 transition-colors"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                Escolher padrão...
              </button>
              <button
                type="button"
                onClick={handleSurpriseMe}
                className="py-1.5 px-2.5 rounded-md border border-hairline surface-elevated hover:border-[var(--accent)] text-muted hover:text-[var(--text-primary)] font-medium flex items-center justify-center gap-1.5 transition-colors"
              >
                <Shuffle className="w-3.5 h-3.5" />
                Surpreenda-me
              </button>
            </div>
          </div>

          {/* Target Panels selector */}
          <div className="pt-2 border-t border-hairline space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-muted">Aplicar nas Peças</span>
              <button
                type="button"
                onClick={() =>
                  onChangePatternConfig({
                    ...patternConfig,
                    enabled: true,
                    targetPanelIds: panels.map((p) => p.id),
                  })
                }
                className="text-[10px] text-[var(--accent)] hover:underline"
              >
                Todas
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {panels.map((panel) => {
                const active = patternConfig.targetPanelIds.includes(panel.id);
                return (
                  <button
                    key={panel.id}
                    type="button"
                    onClick={() => toggleTargetPanel(panel.id)}
                    className={`px-2 py-1 rounded border text-[11px] transition-colors ${
                      active
                        ? 'border-[#3b82f6] bg-[#3b82f6]/15 text-[#60a5fa] font-medium'
                        : 'border-hairline text-muted hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {panel.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Zoom (%) */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-muted">Zoom (Escala)</span>
              <span className="px-2 py-0.5 rounded border border-hairline surface-elevated font-mono tabular-nums text-[11px]">
                {patternConfig.zoomPct} %
              </span>
            </div>
            <input
              type="range"
              min={45}
              max={220}
              step={5}
              value={patternConfig.zoomPct}
              onChange={(e) =>
                onChangePatternConfig({
                  ...patternConfig,
                  enabled: true,
                  zoomPct: Number(e.target.value),
                })
              }
              className="w-full accent-[#3b82f6]"
            />
          </div>

          {/* Angle (°) */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-muted">Ângulo</span>
              <span className="px-2 py-0.5 rounded border border-hairline surface-elevated font-mono tabular-nums text-[11px]">
                {patternConfig.angleDeg} °
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={180}
              step={5}
              value={patternConfig.angleDeg}
              onChange={(e) =>
                onChangePatternConfig({
                  ...patternConfig,
                  enabled: true,
                  angleDeg: Number(e.target.value),
                })
              }
              className="w-full accent-[#3b82f6]"
            />
          </div>

          {/* Make it: Cut out (Vazado) | Engrave | Score */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-muted">Operação do Padrão</span>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg surface-elevated border border-hairline">
              {(
                [
                  ['cut', 'Cortar (Vazado)'],
                  ['engrave', 'Gravar'],
                  ['score', 'Riscar'],
                ] as Array<[LayerRole, string]>
              ).map(([role, label]) => (
                <button
                  key={role}
                  type="button"
                  onClick={() =>
                    onChangePatternConfig({ ...patternConfig, enabled: true, role })
                  }
                  className={`py-1.5 px-1.5 rounded-md text-[11px] font-medium transition-colors ${
                    patternConfig.role === role
                      ? role === 'cut'
                        ? 'bg-[#3b82f6] text-white'
                        : 'btn-accent'
                      : 'text-muted hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Web thickness (mm) + Edge Margin (mm) */}
          <div className="space-y-3 pt-1">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-muted">Espessura da Ponte (Web)</span>
                <span className="px-2 py-0.5 rounded border border-hairline surface-elevated font-mono tabular-nums text-[11px]">
                  {patternConfig.webMm.toFixed(1)} mm
                </span>
              </div>
              <input
                type="range"
                min={0.8}
                max={5.0}
                step={0.1}
                value={patternConfig.webMm}
                onChange={(e) =>
                  onChangePatternConfig({
                    ...patternConfig,
                    enabled: true,
                    webMm: Number(e.target.value),
                  })
                }
                className="w-full accent-[#3b82f6]"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-muted">Margem de Segurança da Borda</span>
                <span className="px-2 py-0.5 rounded border border-hairline surface-elevated font-mono tabular-nums text-[11px]">
                  {patternConfig.marginMm} mm
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={28}
                step={1}
                value={patternConfig.marginMm}
                onChange={(e) =>
                  onChangePatternConfig({
                    ...patternConfig,
                    enabled: true,
                    marginMm: Number(e.target.value),
                  })
                }
                className="w-full accent-[#3b82f6]"
              />
            </div>
          </div>

          {/* Standalone Pattern Plaques / Free Situations (Outside Boxes!) */}
          {onCreateStandalonePatternPanel && (
            <div className="pt-3 border-t border-hairline space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-muted flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Usar Padrão em Outras Situações
                </span>
                <span className="text-[10px] text-subtle">Placa Livre</span>
              </div>
              <p className="text-[11px] text-subtle leading-relaxed">
                Crie uma peça independente (sem precisar de caixa) com o padrão selecionado pronto para corte ou gravação:
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {STANDALONE_PANEL_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      onCreateStandalonePatternPanel(
                        preset.id,
                        preset.defaultW,
                        preset.defaultH,
                        preset.suggestedPatternId
                      )
                    }
                    title={preset.subtitle}
                    className="p-2 rounded-lg border border-hairline surface-elevated hover:border-[var(--accent)] text-left transition-colors"
                  >
                    <div className="font-medium text-[11px] truncate">{preset.label}</div>
                    <div className="text-[10px] font-mono text-muted">
                      {preset.defaultW}×{preset.defaultH} mm
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: IMPORT PHOTOS & DRAWINGS ONTO MODELS (ENGRAVE OR CUT) */}
      {subTab === 'artwork' && (
        <div className="p-3.5 space-y-3.5">
          <input
            ref={artworkFileRef}
            type="file"
            accept=".png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml"
            onChange={handleUploadArtworkFile}
            className="hidden"
          />

          <button
            type="button"
            disabled={importingArtwork}
            onClick={() => artworkFileRef.current?.click()}
            className="w-full py-2.5 px-3 rounded-lg btn-accent font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
          >
            {importingArtwork ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Upload className="w-4 h-4" />
            )}
            {importingArtwork
              ? 'Processando Foto/Desenho...'
              : 'Importar Foto ou Desenho (JPG, PNG, SVG)'}
          </button>

          <div className="p-2.5 rounded-lg border border-hairline surface-elevated text-[11px] text-muted leading-relaxed">
            Aplique <strong>fotos, logotipos ou desenhos</strong> sobre tampas, placas ou qualquer peça do modelo como{' '}
            <strong className="text-blue-400">Gravação</strong> (sempre executada primeiro) ou{' '}
            <strong className="text-red-400">Corte Vazado</strong>.
          </div>

          {artworkError && (
            <div className="p-2 rounded-lg border border-red-500/40 bg-red-500/10 text-red-300 text-[11px]">
              {artworkError}
            </div>
          )}

          {/* Imported Artworks List */}
          {artworkElements.length === 0 ? (
            <div className="py-6 text-center text-muted border border-dashed border-hairline rounded-lg space-y-1">
              <ImagePlus className="w-6 h-6 mx-auto opacity-50" />
              <div>Nenhuma foto ou desenho aplicado ainda.</div>
            </div>
          ) : (
            <div className="space-y-1.5">
              {artworkElements.map((art) => {
                const isSel = art.id === selectedArtworkId;
                return (
                  <div
                    key={art.id}
                    onClick={() => onSelectArtwork(art.id)}
                    className={`p-2 rounded-lg border cursor-pointer flex items-center justify-between gap-2 transition-colors ${
                      isSel
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-hairline surface-elevated hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {art.previewDataUrl && (
                        <img
                          src={art.previewDataUrl}
                          alt={art.name}
                          className="w-9 h-9 rounded border border-hairline object-contain bg-white shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="font-medium truncate">{art.name}</div>
                        <div className="text-[10px] font-mono text-muted">
                          {art.widthMm.toFixed(0)}×{art.heightMm.toFixed(0)}mm ·{' '}
                          {art.role === 'cut'
                            ? 'Corte Vazado'
                            : art.role === 'score'
                              ? 'Risco'
                              : 'Gravação'}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateArtwork(art.id, { enabled: !art.enabled });
                        }}
                        className="p-1 rounded text-muted hover:text-[var(--text-primary)]"
                        title={art.enabled ? 'Ocultar' : 'Ativar'}
                      >
                        {art.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteArtwork(art.id);
                        }}
                        className="p-1 rounded text-muted hover:text-[var(--danger)]"
                        title="Remover arte"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Selected Artwork Inspector */}
          {selectedArtwork && (
            <div className="p-3 rounded-lg border border-hairline surface-elevated space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[11px] uppercase tracking-wide text-muted">
                  Ajustar Arte / Foto Selecionada
                </span>
                {reprocessingId === selectedArtwork.id && (
                  <span className="text-[10px] text-[var(--accent)] flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" /> Convertendo...
                  </span>
                )}
              </div>

              {/* Target Panel Binding */}
              <div>
                <span className="block text-[10px] text-subtle mb-1">Peça Alvo do Modelo</span>
                <select
                  value={selectedArtwork.attachedPanelId ?? ''}
                  onChange={(e) => {
                    const pid = e.target.value || undefined;
                    if (!pid) {
                      onUpdateArtwork(selectedArtwork.id, { attachedPanelId: undefined });
                      return;
                    }
                    const panel = panels.find((p) => p.id === pid);
                    if (panel) {
                      const nextW = Math.min(selectedArtwork.widthMm, Math.max(18, panel.widthMm - 8));
                      const nextH = Number((nextW / Math.max(0.15, selectedArtwork.aspectRatio)).toFixed(1));
                      onUpdateArtwork(selectedArtwork.id, {
                        attachedPanelId: panel.id,
                        sheetIndex: panel.sheetIndex ?? 0,
                        widthMm: Number(nextW.toFixed(1)),
                        heightMm: Math.min(nextH, Math.max(18, panel.heightMm - 8)),
                        x: Number((panel.nestedX + (panel.widthMm - nextW) / 2).toFixed(1)),
                        y: Number((panel.nestedY + (panel.heightMm - Math.min(nextH, panel.heightMm - 8)) / 2).toFixed(1)),
                      });
                    }
                  }}
                  className="w-full px-2 py-1.5 rounded border border-hairline surface-panel text-xs"
                >
                  <option value="">Livre na Chapa {selectedArtwork.sheetIndex + 1}</option>
                  {panels.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label} ({p.widthMm.toFixed(0)}×{p.heightMm.toFixed(0)} mm)
                    </option>
                  ))}
                </select>
              </div>

              {/* Laser Role: Engrave vs Cut vs Score */}
              <div>
                <span className="block text-[10px] text-subtle mb-1">
                  Operação Laser (Gravação sempre executa antes do Corte)
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ['engrave', 'Gravar'],
                      ['cut', 'Cortar Vazado'],
                      ['score', 'Riscar'],
                    ] as Array<[LayerRole, string]>
                  ).map(([r, label]) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        // If user picks Cut on a photo-scanline image, switch automatically to Contour mode!
                        if (
                          r === 'cut' &&
                          selectedArtwork.sourceKind === 'image' &&
                          selectedArtwork.mode === 'photo-scanline'
                        ) {
                          void handleReprocessImageArtwork(selectedArtwork, {
                            mode: 'contour',
                            role: 'cut',
                          });
                        } else {
                          onUpdateArtwork(selectedArtwork.id, { role: r });
                        }
                      }}
                      className={`py-1.5 px-1.5 rounded border text-[11px] font-medium ${
                        selectedArtwork.role === r
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-hairline text-muted'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Raster Image Conversion Mode + Smart Material × Laser Contrast Optimizer */}
              {selectedArtwork.sourceKind === 'image' && (
                <div className="space-y-2.5 pt-1 border-t border-hairline">
                  <div>
                    <span className="block text-[10px] text-subtle mb-1">Modo de Conversão da Imagem</span>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          void handleReprocessImageArtwork(selectedArtwork, {
                            mode: 'photo-scanline',
                            role: 'engrave',
                          })
                        }
                        className={`py-1.5 px-2 rounded border text-[11px] font-medium ${
                          selectedArtwork.mode === 'photo-scanline'
                            ? 'border-[#3b82f6] bg-[#3b82f6]/15 text-[#60a5fa]'
                            : 'border-hairline text-muted'
                        }`}
                      >
                        Foto / Gravura (Meio-Tom)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleReprocessImageArtwork(selectedArtwork, {
                            mode: 'contour',
                          })
                        }
                        className={`py-1.5 px-2 rounded border text-[11px] font-medium ${
                          selectedArtwork.mode === 'contour'
                            ? 'border-[#3b82f6] bg-[#3b82f6]/15 text-[#60a5fa]'
                            : 'border-hairline text-muted'
                        }`}
                      >
                        Desenho / Contorno Vetor
                      </button>
                    </div>
                  </div>

                  <PhotoEngraveAnalyzerCard
                    material={material}
                    machine={machine}
                    sourceDataUrl={selectedArtwork.sourceDataUrl}
                    laserPreviewDataUrl={selectedArtwork.previewDataUrl}
                    materialPreviewDataUrl={selectedArtwork.materialPreviewDataUrl}
                    analysis={analysisByArtId[selectedArtwork.id] ?? null}
                    afterBins32={afterBinsByArtId[selectedArtwork.id]}
                    optimizedForKey={selectedArtwork.optimizedForKey}
                    busy={reprocessingId === selectedArtwork.id}
                    showScanlineDensity={selectedArtwork.mode === 'photo-scanline'}
                    values={{
                      contrast: selectedArtwork.contrast ?? 18,
                      brightness: selectedArtwork.brightness ?? 0,
                      gamma: selectedArtwork.gamma ?? 1.1,
                      sharpen: selectedArtwork.sharpen ?? 32,
                      threshold: selectedArtwork.threshold,
                      invert: selectedArtwork.invert,
                      dithering: selectedArtwork.dithering ?? 'jarvis',
                      scanlineDensity: selectedArtwork.scanlineDensity,
                    }}
                    onChangeValues={(patch: Partial<PhotoTuningValues>) => {
                      void handleReprocessImageArtwork(selectedArtwork, patch);
                    }}
                    onAutoOptimize={() => {
                      void handleAutoOptimizeArtwork(selectedArtwork);
                    }}
                    onApplyEngraveLayerParams={onApplyEngraveLayerParams}
                  />
                </div>
              )}

              {/* Position, Size & Rotation */}
              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-hairline">
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">Posição X (mm)</span>
                  <input
                    type="number"
                    step={1}
                    value={Math.round(selectedArtwork.x)}
                    onChange={(e) =>
                      onUpdateArtwork(selectedArtwork.id, { x: Number(e.target.value) || 0 })
                    }
                    className="w-full px-2 py-1 rounded border border-hairline surface-panel font-mono tabular-nums"
                  />
                </div>
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">Posição Y (mm)</span>
                  <input
                    type="number"
                    step={1}
                    value={Math.round(selectedArtwork.y)}
                    onChange={(e) =>
                      onUpdateArtwork(selectedArtwork.id, { y: Number(e.target.value) || 0 })
                    }
                    className="w-full px-2 py-1 rounded border border-hairline surface-panel font-mono tabular-nums"
                  />
                </div>
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">Largura (mm)</span>
                  <input
                    type="number"
                    min={8}
                    max={380}
                    value={Math.round(selectedArtwork.widthMm)}
                    onChange={(e) => {
                      const nextW = Math.max(8, Number(e.target.value) || 40);
                      const nextH = Number((nextW / Math.max(0.15, selectedArtwork.aspectRatio)).toFixed(1));
                      onUpdateArtwork(selectedArtwork.id, { widthMm: nextW, heightMm: nextH });
                    }}
                    className="w-full px-2 py-1 rounded border border-hairline surface-panel font-mono tabular-nums"
                  />
                </div>
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">Altura (mm)</span>
                  <input
                    type="number"
                    min={8}
                    max={380}
                    value={Math.round(selectedArtwork.heightMm)}
                    onChange={(e) => {
                      const nextH = Math.max(8, Number(e.target.value) || 40);
                      const nextW = Number((nextH * Math.max(0.15, selectedArtwork.aspectRatio)).toFixed(1));
                      onUpdateArtwork(selectedArtwork.id, { widthMm: nextW, heightMm: nextH });
                    }}
                    className="w-full px-2 py-1 rounded border border-hairline surface-panel font-mono tabular-nums"
                  />
                </div>
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">Rotação (°)</span>
                  <input
                    type="number"
                    min={-180}
                    max={180}
                    step={5}
                    value={selectedArtwork.rotationDeg}
                    onChange={(e) =>
                      onUpdateArtwork(selectedArtwork.id, {
                        rotationDeg: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full px-2 py-1 rounded border border-hairline surface-panel font-mono tabular-nums"
                  />
                </div>
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">Traços Gerados</span>
                  <div className="px-2 py-1 rounded border border-hairline surface-panel font-mono text-muted">
                    {selectedArtwork.normalizedPaths.length} vetores
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onCenterArtworkOnSelectedPanel(selectedArtwork.id)}
                className="w-full py-1.5 px-2.5 rounded border border-hairline surface-panel hover:border-[var(--accent)] text-[11px] font-medium flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                Centralizar Arte na Peça Selecionada
              </button>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: TEXTS & NAMES (Manual position, resize & Cut/Engrave routing) */}
      {subTab === 'texts' && (
        <div className="p-3.5 space-y-3.5">
          <button
            type="button"
            onClick={onAddText}
            className="w-full py-2 px-3 rounded-lg btn-accent font-medium flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Adicionar Nome ou Texto na Chapa {activeSheetIndex + 1}
          </button>

          <div className="p-2.5 rounded-lg border border-hairline surface-elevated text-[11px] text-muted leading-relaxed">
            Clique e arraste qualquer texto diretamente no <strong>Canvas 2D</strong> para posicionar manualmente, ou puxe as alças nos cantos para redimensionar.
          </div>

          {/* List of text elements */}
          {textElements.length === 0 ? (
            <div className="py-6 text-center text-muted border border-dashed border-hairline rounded-lg">
              Nenhum texto adicionado ainda.
            </div>
          ) : (
            <div className="space-y-1.5">
              {textElements.map((txt) => {
                const isSel = txt.id === selectedTextId;
                return (
                  <div
                    key={txt.id}
                    onClick={() => onSelectText(txt.id)}
                    className={`p-2 rounded-lg border cursor-pointer flex items-center justify-between gap-2 transition-colors ${
                      isSel
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-hairline surface-elevated hover:border-white/20'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-medium truncate">{txt.text || '(Texto vazio)'}</div>
                      <div className="text-[10px] font-mono text-muted">
                        Chapa {txt.sheetIndex + 1} · {txt.widthMm.toFixed(0)}×{txt.heightMm.toFixed(0)} mm ·{' '}
                        {txt.role === 'cut' ? 'Corte Vazado' : txt.role === 'engrave' ? 'Gravação' : 'Risco'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateText(txt.id, { enabled: !txt.enabled });
                        }}
                        className="p-1 rounded text-muted hover:text-[var(--text-primary)]"
                        title={txt.enabled ? 'Ocultar' : 'Ativar'}
                      >
                        {txt.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteText(txt.id);
                        }}
                        className="p-1 rounded text-muted hover:text-[var(--danger)]"
                        title="Excluir texto"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Selected Text Inspector */}
          {selectedText && (
            <div className="p-3 rounded-lg border border-hairline surface-elevated space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[11px] uppercase tracking-wide text-muted">
                  Editar Texto Selecionado
                </span>
                <button
                  type="button"
                  onClick={() => onDuplicateText(selectedText.id)}
                  className="text-[11px] text-[var(--accent)] flex items-center gap-1 hover:underline"
                >
                  <Copy className="w-3 h-3" /> Duplicar
                </button>
              </div>

              <div>
                <span className="block text-[10px] text-subtle mb-1">Texto / Nome</span>
                <input
                  type="text"
                  maxLength={44}
                  value={selectedText.text}
                  onChange={(e) => onUpdateText(selectedText.id, { text: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded border border-hairline surface-panel text-xs font-medium"
                />
              </div>

              {/* Cut vs Engrave vs Score */}
              <div>
                <span className="block text-[10px] text-subtle mb-1">Roteiro de Laser</span>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ['engrave', 'Gravar'],
                      ['cut', 'Cortar Vazado'],
                      ['score', 'Riscar'],
                    ] as Array<[LayerRole, string]>
                  ).map(([r, label]) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() =>
                        onUpdateText(selectedText.id, {
                          role: r,
                          fontStyle: r === 'cut' && selectedText.fontStyle === 'single-stroke' ? 'stencil' : selectedText.fontStyle,
                        })
                      }
                      className={`py-1 px-1.5 rounded border text-[11px] font-medium ${
                        selectedText.role === r
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-hairline text-muted'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Font Style */}
              <div>
                <span className="block text-[10px] text-subtle mb-1">Estilo Vetorial da Fonte</span>
                <select
                  value={selectedText.fontStyle}
                  onChange={(e) =>
                    onUpdateText(selectedText.id, { fontStyle: e.target.value as TextFontStyle })
                  }
                  className="w-full px-2 py-1.5 rounded border border-hairline surface-panel text-xs"
                >
                  <option value="single-stroke">Traço Único CNC (Gravação rápida)</option>
                  <option value="block-outline">Contorno Bloco (Letras grossas)</option>
                  <option value="stencil">Stencil Vazado (Com pontes p/ corte)</option>
                </select>
              </div>

              {/* Exact Position, Size & Rotation */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">Posição X (mm)</span>
                  <input
                    type="number"
                    step={1}
                    value={Math.round(selectedText.x)}
                    onChange={(e) => onUpdateText(selectedText.id, { x: Number(e.target.value) || 0 })}
                    className="w-full px-2 py-1 rounded border border-hairline surface-panel font-mono tabular-nums"
                  />
                </div>
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">Posição Y (mm)</span>
                  <input
                    type="number"
                    step={1}
                    value={Math.round(selectedText.y)}
                    onChange={(e) => onUpdateText(selectedText.id, { y: Number(e.target.value) || 0 })}
                    className="w-full px-2 py-1 rounded border border-hairline surface-panel font-mono tabular-nums"
                  />
                </div>
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">
                    Largura (mm · {(selectedText.widthMm / 10).toFixed(1)} cm)
                  </span>
                  <input
                    type="number"
                    min={5}
                    max={380}
                    value={Math.round(selectedText.widthMm)}
                    onChange={(e) =>
                      onUpdateText(selectedText.id, {
                        widthMm: Math.max(5, Number(e.target.value) || 20),
                      })
                    }
                    className="w-full px-2 py-1 rounded border border-hairline surface-panel font-mono tabular-nums"
                  />
                </div>
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">
                    Altura (mm · {(selectedText.heightMm / 10).toFixed(1)} cm)
                  </span>
                  <input
                    type="number"
                    min={3}
                    max={200}
                    value={Math.round(selectedText.heightMm)}
                    onChange={(e) =>
                      onUpdateText(selectedText.id, {
                        heightMm: Math.max(3, Number(e.target.value) || 8),
                      })
                    }
                    className="w-full px-2 py-1 rounded border border-hairline surface-panel font-mono tabular-nums"
                  />
                </div>
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">Rotação (°)</span>
                  <input
                    type="number"
                    min={-180}
                    max={180}
                    step={5}
                    value={selectedText.rotationDeg}
                    onChange={(e) =>
                      onUpdateText(selectedText.id, { rotationDeg: Number(e.target.value) || 0 })
                    }
                    className="w-full px-2 py-1 rounded border border-hairline surface-panel font-mono tabular-nums"
                  />
                </div>
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">Chapa</span>
                  <select
                    value={selectedText.sheetIndex}
                    onChange={(e) =>
                      onUpdateText(selectedText.id, { sheetIndex: Number(e.target.value) })
                    }
                    className="w-full px-2 py-1 rounded border border-hairline surface-panel font-mono"
                  >
                    {Array.from({ length: Math.max(sheetCount, selectedText.sheetIndex + 1) }).map(
                      (_, idx) => (
                        <option key={idx} value={idx}>
                          Chapa {idx + 1}
                        </option>
                      )
                    )}
                  </select>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onCenterTextOnSelectedPanel(selectedText.id)}
                className="w-full py-1.5 px-2.5 rounded border border-hairline surface-panel hover:border-[var(--accent)] text-[11px] font-medium flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                Centralizar na Peça Selecionada
              </button>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: MULTI-SHEET (40x40cm DEFAULT) & CUT/ENGRAVE ROUTING */}
      {subTab === 'routing' && (
        <div className="p-3.5 space-y-4">
          {/* Sheet Size Configuration */}
          <div className="p-3 rounded-lg border border-hairline surface-elevated space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[var(--accent)]" />
                Tamanho da Chapa de Corte
              </span>
              <span className="font-mono text-[10px] text-subtle">
                {sheetCount} chapa{sheetCount > 1 ? 's' : ''}
              </span>
            </div>

            <div className="flex flex-wrap gap-1">
              {SHEET_SIZE_PRESETS.map((preset) => {
                const isCur =
                  sheetConfig.widthMm === preset.widthMm &&
                  sheetConfig.heightMm === preset.heightMm;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      onChangeSheetConfig({
                        ...sheetConfig,
                        widthMm: preset.widthMm,
                        heightMm: preset.heightMm,
                      })
                    }
                    className={`px-2 py-1 rounded border text-[10px] transition-colors ${
                      isCur
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                        : 'border-hairline text-muted hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="block text-[10px] text-subtle mb-0.5">Largura Chapa (mm)</span>
                <input
                  type="number"
                  min={80}
                  max={1200}
                  value={sheetConfig.widthMm}
                  onChange={(e) =>
                    onChangeSheetConfig({
                      ...sheetConfig,
                      widthMm: Math.max(80, Math.min(1200, Number(e.target.value) || 400)),
                    })
                  }
                  className="w-full px-2 py-1 rounded border border-hairline surface-panel font-mono tabular-nums"
                />
              </div>
              <div>
                <span className="block text-[10px] text-subtle mb-0.5">Altura Chapa (mm)</span>
                <input
                  type="number"
                  min={80}
                  max={1200}
                  value={sheetConfig.heightMm}
                  onChange={(e) =>
                    onChangeSheetConfig({
                      ...sheetConfig,
                      heightMm: Math.max(80, Math.min(1200, Number(e.target.value) || 400)),
                    })
                  }
                  className="w-full px-2 py-1 rounded border border-hairline surface-panel font-mono tabular-nums"
                />
              </div>
            </div>

            {sheetConfig.widthMm > machine.bedWidthMm || sheetConfig.heightMm > machine.bedHeightMm ? (
              <div className="text-[10px] text-[var(--warning)]">
                A chapa ({sheetConfig.widthMm}×{sheetConfig.heightMm} mm) é maior que a mesa da{' '}
                {machine.name} ({machine.bedWidthMm}×{machine.bedHeightMm} mm).
              </div>
            ) : null}

            <button
              type="button"
              onClick={onRepackSheets}
              className="w-full py-1.5 px-2.5 rounded-md btn-accent font-medium"
            >
              Auto-Distribuir Peças nas Chapas ({sheetConfig.widthMm / 10}×{sheetConfig.heightMm / 10} cm)
            </button>
          </div>

          {/* Per-Panel Element Routing: Cut (Vazado) vs Engrave vs Score */}
          <div className="space-y-2">
            <div className="font-semibold text-[11px] text-muted uppercase tracking-wide">
              Roteiro por Peça (Corte Vazado × Gravação)
            </div>

            <div className="space-y-2">
              {panels.map((panel) => {
                const isSel = selectedPanelId === panel.id;
                const holeCount = panel.paths.filter((p) => p.isHole && !p.ignored).length;
                const engraveCount = panel.paths.filter(
                  (p) => !p.isHole && p.role !== 'cut' && !p.ignored
                ).length;

                return (
                  <div
                    key={panel.id}
                    onClick={() => onSelectPanel(panel.id)}
                    className={`p-2.5 rounded-lg border space-y-2 cursor-pointer transition-colors ${
                      isSel
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-hairline surface-elevated'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium truncate">{panel.label}</div>
                        <div className="text-[10px] font-mono text-muted">
                          {panel.widthMm.toFixed(0)}×{panel.heightMm.toFixed(0)} mm · {panel.paths.length} traços
                        </div>
                      </div>
                      <select
                        value={panel.sheetIndex ?? 0}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => onMovePanelToSheet(panel.id, Number(e.target.value))}
                        className="px-1.5 py-0.5 rounded border border-hairline surface-panel text-[10px] font-mono"
                        title="Mover peça para outra chapa"
                      >
                        {Array.from({ length: Math.max(sheetCount + 1, 2) }).map((_, idx) => (
                          <option key={idx} value={idx}>
                            Chapa {idx + 1}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Quick Routing controls per geometric group */}
                    <div className="grid grid-cols-1 gap-1 text-[10px]" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-muted">Contorno externo:</span>
                        <div className="flex gap-1">
                          {(
                            [
                              ['cut', 'Cortar'],
                              ['engrave', 'Gravar'],
                              ['score', 'Riscar'],
                              ['ignore', 'Off'],
                            ] as const
                          ).map(([act, lbl]) => (
                            <button
                              key={act}
                              type="button"
                              onClick={() => onChangePanelGroupRole(panel.id, 'outer', act)}
                              className="px-1.5 py-0.5 rounded border border-hairline surface-panel hover:border-[var(--accent)]"
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                      </div>

                      {holeCount > 0 && (
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-muted">Internos/Furos ({holeCount}):</span>
                          <div className="flex gap-1">
                            {(
                              [
                                ['cut', 'Vazar'],
                                ['engrave', 'Gravar'],
                                ['score', 'Riscar'],
                                ['ignore', 'Off'],
                              ] as const
                            ).map(([act, lbl]) => (
                              <button
                                key={act}
                                type="button"
                                onClick={() => onChangePanelGroupRole(panel.id, 'holes', act)}
                                className="px-1.5 py-0.5 rounded border border-hairline surface-panel hover:border-[var(--accent)]"
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {engraveCount > 0 && (
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-muted">Detalhes ({engraveCount}):</span>
                          <div className="flex gap-1">
                            {(
                              [
                                ['engrave', 'Gravar'],
                                ['cut', 'Vazar'],
                                ['score', 'Riscar'],
                                ['ignore', 'Off'],
                              ] as const
                            ).map(([act, lbl]) => (
                              <button
                                key={act}
                                type="button"
                                onClick={() => onChangePanelGroupRole(panel.id, 'engrave', act)}
                                className="px-1.5 py-0.5 rounded border border-hairline surface-panel hover:border-[var(--accent)]"
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
