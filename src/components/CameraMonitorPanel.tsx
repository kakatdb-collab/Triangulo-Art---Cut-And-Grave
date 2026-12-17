import React, { useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  ExternalLink,
  Eye,
  FlipHorizontal,
  FlipVertical,
  Globe,
  MonitorPlay,
  Radio,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Scissors,
  Sparkles,
  Square,
  Tv,
  Upload,
  Video,
  VideoOff,
  Wifi,
} from 'lucide-react';
import {
  CadPanel,
  CameraOverlayConfig,
  RemoteMonitorSession,
  SheetConfig,
} from '../types/cad';
import {
  detectCutContoursFromMedia,
  generateDemoPrintedStickerSheetCanvas,
  PrintCutGuideMode,
  WebcamPrintCutResult,
} from '../engine/webcamCutDetector';

interface CameraDeviceInfo {
  deviceId: string;
  label: string;
}

interface CameraMonitorPanelProps {
  cameraOverlay: CameraOverlayConfig;
  onChangeCameraOverlay: (patch: Partial<CameraOverlayConfig>) => void;
  onResetCameraCalibration: () => void;
  webcamActive: boolean;
  webcamError: string | null;
  availableCameras: CameraDeviceInfo[];
  onRefreshCameras: () => void;
  onStartWebcam: (deviceId?: string) => void;
  onStopWebcam: () => void;
  onCaptureBedSnapshot: () => void;
  // Remote broadcast state
  isBroadcasting: boolean;
  broadcastError: string | null;
  broadcastShareUrl: string | null;
  broadcastViewers: number;
  onStartBroadcast: () => void;
  onStopBroadcast: () => void;
  // Multi-instance identity & account streams
  instanceId: string;
  instanceLabel: string;
  onChangeInstanceLabel: (label: string) => void;
  isSignedIn: boolean;
  myActiveSessions: RemoteMonitorSession[];
  onRefreshMySessions: () => void;
  watchingSessionId: string | null;
  onWatchSession: (session: RemoteMonitorSession) => void;
  onStopWatchingSession: () => void;
  // Optical Print & Cut from Webcam / Photo
  sheetConfig: SheetConfig;
  activeSheetIndex: number;
  webcamVideoElement: HTMLVideoElement | null;
  onApplyPrintCutPanels: (panels: CadPanel[], previewSnapshotDataUrl: string) => void;
}

export const CameraMonitorPanel: React.FC<CameraMonitorPanelProps> = ({
  cameraOverlay,
  onChangeCameraOverlay,
  onResetCameraCalibration,
  webcamActive,
  webcamError,
  availableCameras,
  onRefreshCameras,
  onStartWebcam,
  onStopWebcam,
  onCaptureBedSnapshot,
  isBroadcasting,
  broadcastError,
  broadcastShareUrl,
  broadcastViewers,
  onStartBroadcast,
  onStopBroadcast,
  instanceId,
  instanceLabel,
  onChangeInstanceLabel,
  isSignedIn,
  myActiveSessions,
  onRefreshMySessions,
  watchingSessionId,
  onWatchSession,
  onStopWatchingSession,
  sheetConfig,
  activeSheetIndex,
  webcamVideoElement,
  onApplyPrintCutPanels,
}) => {
  const [subTab, setSubTab] = useState<'overlay' | 'printcut' | 'remote'>('overlay');
  const [copied, setCopied] = useState(false);
  const [urlInput, setUrlInput] = useState(cameraOverlay.streamUrl);
  const [urlError, setUrlError] = useState<string | null>(null);

  // Print & Cut Optical Contour Detector state
  const photoUploadRef = useRef<HTMLInputElement>(null);
  const [guideMode, setGuideMode] = useState<PrintCutGuideMode>('dark-line');
  const [sensitivity, setSensitivity] = useState(48);
  const [minObjectSizeMm, setMinObjectSizeMm] = useState(12);
  const [offsetMm, setOffsetMm] = useState(0);
  const [snapCircles, setSnapCircles] = useState(true);
  const [printCutError, setPrintCutError] = useState<string | null>(null);
  const [printCutResult, setPrintCutResult] = useState<WebcamPrintCutResult | null>(null);
  const [printCutSourceUrl, setPrintCutSourceUrl] = useState<string | null>(null);

  const runDetectionOnSource = (
    media: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
    snapshotUrl: string
  ) => {
    setPrintCutError(null);
    try {
      const res = detectCutContoursFromMedia(media, {
        guideMode,
        sensitivity,
        minObjectSizeMm,
        offsetMm,
        snapCircles,
        sheetWidthMm: sheetConfig.widthMm,
        sheetHeightMm: sheetConfig.heightMm,
        sheetIndex: activeSheetIndex,
      });
      setPrintCutResult(res);
      setPrintCutSourceUrl(snapshotUrl);
      if (res.stickers.length === 0) {
        setPrintCutError(
          'Nenhum contorno encontrado com estes parâmetros. Aumente a sensibilidade ou mude a cor da linha guia.'
        );
      }
    } catch (err) {
      setPrintCutError(err instanceof Error ? err.message : 'Erro ao analisar contornos da folha.');
    }
  };

  const handleScanLiveWebcam = () => {
    if (!webcamActive || !webcamVideoElement || webcamVideoElement.videoWidth === 0) {
      setPrintCutError(
        'Conecte a Webcam USB na aba "Chapa 2D" primeiro, ou carregue uma foto / teste a Folha Demo abaixo.'
      );
      return;
    }
    const snap = document.createElement('canvas');
    snap.width = webcamVideoElement.videoWidth;
    snap.height = webcamVideoElement.videoHeight;
    const ctx = snap.getContext('2d');
    if (ctx) ctx.drawImage(webcamVideoElement, 0, 0);
    runDetectionOnSource(webcamVideoElement, snap.toDataURL('image/jpeg', 0.88));
  };

  const handleScanSnapshot = () => {
    if (!cameraOverlay.snapshotDataUrl) {
      setPrintCutError('Nenhuma Foto Fixa capturada ainda.');
      return;
    }
    const img = new Image();
    img.onload = () => runDetectionOnSource(img, cameraOverlay.snapshotDataUrl!);
    img.onerror = () => setPrintCutError('Falha ao ler a Foto Fixa.');
    img.src = cameraOverlay.snapshotDataUrl;
  };

  const handleUploadSheetPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const img = new Image();
      img.onload = () => runDetectionOnSource(img, dataUrl);
      img.onerror = () => setPrintCutError('Falha ao decodificar foto enviada.');
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleRunDemoStickerSheet = () => {
    const demoCanvas = generateDemoPrintedStickerSheetCanvas(sheetConfig, guideMode);
    runDetectionOnSource(demoCanvas, demoCanvas.toDataURL('image/jpeg', 0.9));
  };

  const handleApplyStreamUrl = () => {
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setUrlError(null);
      onChangeCameraOverlay({ streamUrl: '', sourceType: 'webcam' });
      return;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        setUrlError('Use apenas endereços http:// ou https:// da câmera.');
        return;
      }
      setUrlError(null);
      onChangeCameraOverlay({
        streamUrl: trimmed,
        sourceType: 'url',
        enabled: true,
      });
    } catch {
      setUrlError('URL inválida. Ex.: http://192.168.1.50:8080/video');
    }
  };

  const handleCopyLink = async () => {
    if (!broadcastShareUrl) return;
    try {
      await navigator.clipboard.writeText(broadcastShareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // fallback select
    }
  };

  const otherInstances = myActiveSessions.filter((s) => s.instanceId !== instanceId);

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Header & Sub-tabs */}
      <div className="p-3 border-b border-hairline space-y-2.5 shrink-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="text-xs font-semibold uppercase tracking-wider">Câmera & Monitor</h2>
          </div>
          {isBroadcasting && (
            <span className="flex items-center gap-1 text-[10px] font-mono text-red-400">
              <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
              AO VIVO
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1 p-0.5 rounded-md border border-hairline surface-elevated text-[11px]">
          <button
            type="button"
            onClick={() => setSubTab('overlay')}
            className={`py-1.5 rounded font-medium flex items-center justify-center gap-1 transition-colors ${
              subTab === 'overlay' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
            }`}
          >
            <Video className="w-3 h-3" />
            Tela Webcam
          </button>
          <button
            type="button"
            onClick={() => setSubTab('printcut')}
            className={`py-1.5 rounded font-medium flex items-center justify-center gap-1 transition-colors ${
              subTab === 'printcut' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
            }`}
          >
            <ScanLine className="w-3 h-3" />
            Print & Cut
          </button>
          <button
            type="button"
            onClick={() => setSubTab('remote')}
            className={`py-1.5 rounded font-medium flex items-center justify-center gap-1 transition-colors ${
              subTab === 'remote' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
            }`}
          >
            <Radio className="w-3 h-3" />
            Remoto
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
        {subTab === 'overlay' ? (
          <>
            {/* Source Selection */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                  Fonte de Vídeo
                </span>
                <button
                  type="button"
                  onClick={onRefreshCameras}
                  className="text-[11px] text-muted hover:text-[var(--text-primary)] flex items-center gap-1"
                  title="Detectar webcams conectadas"
                >
                  <RefreshCw className="w-3 h-3" />
                  Atualizar
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ['webcam', 'Webcam USB'],
                    ['snapshot', 'Foto Fixa'],
                    ['url', 'Câmera IP'],
                  ] as const
                ).map(([src, label]) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => onChangeCameraOverlay({ sourceType: src })}
                    className={`py-1.5 px-1.5 rounded border text-[11px] font-medium transition-colors ${
                      cameraOverlay.sourceType === src
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Webcam Controls */}
              {cameraOverlay.sourceType !== 'url' && (
                <div className="space-y-2 pt-1">
                  <select
                    value={cameraOverlay.deviceId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      onChangeCameraOverlay({ deviceId: nextId });
                      if (webcamActive) onStartWebcam(nextId);
                    }}
                    className="w-full px-2 py-1.5 rounded border border-hairline surface-elevated text-xs"
                  >
                    <option value="">Webcam padrão do computador</option>
                    {availableCameras.map((cam, idx) => (
                      <option key={cam.deviceId || idx} value={cam.deviceId}>
                        {cam.label || `Câmera USB ${idx + 1}`}
                      </option>
                    ))}
                  </select>

                  <div className="grid grid-cols-2 gap-1.5">
                    {!webcamActive ? (
                      <button
                        type="button"
                        onClick={() => onStartWebcam(cameraOverlay.deviceId || undefined)}
                        className="py-1.5 px-2.5 rounded btn-accent font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Video className="w-3.5 h-3.5" />
                        Conectar Câmera
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onStopWebcam}
                        className="py-1.5 px-2.5 rounded border border-red-500/40 bg-red-500/10 text-red-400 font-semibold flex items-center justify-center gap-1.5 hover:bg-red-500/20"
                      >
                        <VideoOff className="w-3.5 h-3.5" />
                        Desligar
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!webcamActive}
                      onClick={onCaptureBedSnapshot}
                      className="py-1.5 px-2.5 rounded border border-hairline surface-elevated hover:border-[var(--accent)] disabled:opacity-40 font-medium flex items-center justify-center gap-1.5"
                      title="Congela uma foto nítida da chapa para posicionar peças com calma"
                    >
                      <Camera className="w-3.5 h-3.5 text-[var(--accent)]" />
                      Foto da Chapa
                    </button>
                  </div>

                  {webcamError && (
                    <div className="p-2 rounded border border-red-500/40 bg-red-500/10 text-red-300 text-[11px] leading-relaxed">
                      {webcamError}
                    </div>
                  )}
                </div>
              )}

              {/* IP Camera URL */}
              {cameraOverlay.sourceType === 'url' && (
                <div className="space-y-1.5 pt-1">
                  <label className="text-[11px] text-muted block">
                    Endereço MJPEG / Snapshot da Câmera IP (Wi-Fi)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="url"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="http://192.168.1.50:8080/video"
                      className="flex-1 min-w-0 px-2 py-1.5 rounded border border-hairline surface-elevated text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleApplyStreamUrl}
                      className="px-2.5 py-1.5 rounded btn-accent font-semibold shrink-0"
                    >
                      Aplicar
                    </button>
                  </div>
                  {urlError && <p className="text-[11px] text-red-400">{urlError}</p>}
                  <p className="text-[10px] text-subtle leading-relaxed">
                    Carregado diretamente pelo seu navegador (ideal para câmeras IP locais ou apps como IP Webcam / DroidCam).
                  </p>
                </div>
              )}
            </div>

            {/* Overlay Toggle & Calibration */}
            <div className="p-2.5 rounded-lg border border-hairline surface-elevated space-y-3">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cameraOverlay.enabled}
                    onChange={(e) => onChangeCameraOverlay({ enabled: e.target.checked })}
                    className="accent-[var(--accent)]"
                  />
                  Projetar na Chapa 2D
                </label>
                <button
                  type="button"
                  onClick={onResetCameraCalibration}
                  className="text-[10px] text-muted hover:text-[var(--text-primary)] flex items-center gap-1"
                  title="Resetar calibração"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => onChangeCameraOverlay({ fitToSheet: true })}
                  className={`py-1 rounded border ${
                    cameraOverlay.fitToSheet
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                      : 'border-hairline text-muted'
                  }`}
                >
                  Alinhar à Chapa
                </button>
                <button
                  type="button"
                  onClick={() => onChangeCameraOverlay({ fitToSheet: false })}
                  className={`py-1 rounded border ${
                    !cameraOverlay.fitToSheet
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                      : 'border-hairline text-muted'
                  }`}
                >
                  Alinhar à Mesa
                </button>
              </div>

              {/* Opacity */}
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted">Opacidade da Câmera</span>
                  <span className="font-mono">{Math.round(cameraOverlay.opacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={cameraOverlay.opacity}
                  onChange={(e) => onChangeCameraOverlay({ opacity: Number(e.target.value) })}
                  className="w-full accent-[var(--accent)]"
                />
              </div>

              {/* Scale */}
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted">Escala / Calibração Lente</span>
                  <span className="font-mono">{Math.round(cameraOverlay.scale * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={2.2}
                  step={0.02}
                  value={cameraOverlay.scale}
                  onChange={(e) => onChangeCameraOverlay({ scale: Number(e.target.value) })}
                  className="w-full accent-[var(--accent)]"
                />
              </div>

              {/* Offset X / Y */}
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-muted">Desloc. X</span>
                    <span className="font-mono">{cameraOverlay.offsetXMm} mm</span>
                  </div>
                  <input
                    type="range"
                    min={-150}
                    max={150}
                    step={1}
                    value={cameraOverlay.offsetXMm}
                    onChange={(e) => onChangeCameraOverlay({ offsetXMm: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-muted">Desloc. Y</span>
                    <span className="font-mono">{cameraOverlay.offsetYMm} mm</span>
                  </div>
                  <input
                    type="range"
                    min={-150}
                    max={150}
                    step={1}
                    value={cameraOverlay.offsetYMm}
                    onChange={(e) => onChangeCameraOverlay({ offsetYMm: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
              </div>

              {/* Rotation */}
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted">Rotação da Câmera</span>
                  <span className="font-mono">{cameraOverlay.rotationDeg}°</span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={1}
                  value={cameraOverlay.rotationDeg}
                  onChange={(e) => onChangeCameraOverlay({ rotationDeg: Number(e.target.value) })}
                  className="w-full accent-[var(--accent)]"
                />
              </div>

              {/* Flip H / V */}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onChangeCameraOverlay({ flipX: !cameraOverlay.flipX })}
                  className={`py-1.5 rounded border text-[11px] flex items-center justify-center gap-1 ${
                    cameraOverlay.flipX
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-hairline text-muted'
                  }`}
                >
                  <FlipHorizontal className="w-3.5 h-3.5" />
                  Espelhar H
                </button>
                <button
                  type="button"
                  onClick={() => onChangeCameraOverlay({ flipY: !cameraOverlay.flipY })}
                  className={`py-1.5 rounded border text-[11px] flex items-center justify-center gap-1 ${
                    cameraOverlay.flipY
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-hairline text-muted'
                  }`}
                >
                  <FlipVertical className="w-3.5 h-3.5" />
                  Espelhar V
                </button>
              </div>
            </div>

            <div className="p-2.5 rounded-lg border border-hairline text-[11px] text-muted leading-relaxed">
              <strong className="text-[var(--text-primary)]">Dica de precisão:</strong> tire uma foto fixa da chapa real, alinhe os cantos com a borda laranja da chapa 2D e arraste suas peças e textos direto sobre retalhos aproveitáveis.
            </div>
          </>
        ) : subTab === 'printcut' ? (
          <>
            {/* Optical Print & Cut via Webcam / Printed Sheet */}
            <div className="p-2.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-[11px] text-cyan-100 leading-relaxed space-y-1">
              <div className="font-semibold flex items-center gap-1.5 text-cyan-200">
                <Scissors className="w-3.5 h-3.5" />
                Recorte Automático de Adesivos (Print & Cut)
              </div>
              <p className="text-[10.5px] text-cyan-100/85">
                Coloque a folha impressa com logos e linha guia na mesa ({sheetConfig.widthMm}×{sheetConfig.heightMm} mm). A câmera identifica cada contorno e gera a programação de corte laser automaticamente.
              </p>
            </div>

            {/* Guide Line Color / Detection Mode */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted block">
                1. Tipo da Linha Guia Impressa
              </span>
              <select
                value={guideMode}
                onChange={(e) => setGuideMode(e.target.value as PrintCutGuideMode)}
                className="w-full px-2 py-1.5 rounded border border-hairline surface-elevated text-xs"
              >
                <option value="dark-line">Linha Preta / Contorno Escuro (Padrão)</option>
                <option value="magenta-guide">Linha Magenta / Rosa (CutContour Gráfico)</option>
                <option value="cyan-guide">Linha Ciano / Azul Claro</option>
                <option value="red-guide">Linha Vermelha</option>
                <option value="any-sticker">Qualquer Logo/Adesivo em Folha Branca</option>
              </select>
            </div>

            {/* Detection Tuning Controls */}
            <div className="p-2.5 rounded-lg border border-hairline surface-elevated space-y-2.5">
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted">Sensibilidade da Linha</span>
                  <span className="font-mono">{sensitivity}%</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={90}
                  step={1}
                  value={sensitivity}
                  onChange={(e) => setSensitivity(Number(e.target.value))}
                  className="w-full accent-[var(--accent)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">Tam. Mínimo (mm)</span>
                  <input
                    type="number"
                    min={4}
                    max={150}
                    value={minObjectSizeMm}
                    onChange={(e) => setMinObjectSizeMm(Math.max(4, Number(e.target.value) || 10))}
                    className="w-full px-2 py-1 rounded border border-hairline surface-panel font-mono text-xs"
                  />
                </div>
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">Margem/Sangria (mm)</span>
                  <input
                    type="number"
                    min={-3}
                    max={8}
                    step={0.5}
                    value={offsetMm}
                    onChange={(e) => setOffsetMm(Number(e.target.value) || 0)}
                    className="w-full px-2 py-1 rounded border border-hairline surface-panel font-mono text-xs"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={snapCircles}
                  onChange={(e) => setSnapCircles(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>Ajustar adesivos redondos para círculos perfeitos</span>
              </label>
            </div>

            {/* Capture & Scan Action Buttons */}
            <input
              ref={photoUploadRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleUploadSheetPhoto}
              className="hidden"
            />
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={handleScanLiveWebcam}
                className="w-full py-2 px-3 rounded-md btn-accent font-semibold flex items-center justify-center gap-1.5"
              >
                <ScanLine className="w-4 h-4" />
                Escanear Contornos pela Webcam Agora
              </button>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => photoUploadRef.current?.click()}
                  className="py-1.5 px-2 rounded border border-hairline surface-elevated hover:border-[var(--accent)] text-[11px] font-medium flex items-center justify-center gap-1"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Foto da Folha
                </button>
                <button
                  type="button"
                  onClick={handleRunDemoStickerSheet}
                  className="py-1.5 px-2 rounded border border-hairline surface-elevated hover:border-[var(--accent)] text-[11px] font-medium flex items-center justify-center gap-1"
                  title="Simula uma folha impressa com 6 logos circulares e linha guia"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Testar 6 Logos
                </button>
              </div>

              {cameraOverlay.snapshotDataUrl && (
                <button
                  type="button"
                  onClick={handleScanSnapshot}
                  className="w-full py-1.5 px-2 rounded border border-hairline surface-elevated hover:border-[var(--accent)] text-[11px] text-muted hover:text-[var(--text-primary)]"
                >
                  Re-escanear Foto Fixa da Chapa
                </button>
              )}
            </div>

            {printCutError && (
              <div className="p-2 rounded border border-amber-500/40 bg-amber-500/10 text-amber-200 text-[11px] leading-snug">
                {printCutError}
              </div>
            )}

            {/* Annotated Detection Preview + 1-Click Cut Program Generation */}
            {printCutResult && (
              <div className="p-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-emerald-300">
                    {printCutResult.stickers.length} contorno(s) identificado(s)
                  </span>
                  <span className="font-mono text-[10px] text-muted">
                    {sheetConfig.widthMm}×{sheetConfig.heightMm}mm
                  </span>
                </div>

                <img
                  src={printCutResult.annotatedPreviewDataUrl}
                  alt="Prévia de contornos detectados"
                  className="w-full rounded border border-hairline object-contain bg-slate-950"
                />

                {printCutResult.stickers.length > 0 && (
                  <>
                    <div className="max-h-24 overflow-y-auto space-y-1 font-mono text-[10px]">
                      {printCutResult.stickers.map((st) => (
                        <div
                          key={st.id}
                          className="flex items-center justify-between px-1.5 py-0.5 rounded bg-slate-900/70 border border-hairline"
                        >
                          <span className="text-emerald-300">
                            #{st.index} {st.isCircleFitted ? 'Círculo' : 'Contorno'}
                          </span>
                          <span className="text-muted">
                            {st.widthMm.toFixed(1)}×{st.heightMm.toFixed(1)}mm · X{st.cxMm.toFixed(0)} Y
                            {st.cyMm.toFixed(0)}
                          </span>
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (printCutSourceUrl) {
                          onApplyPrintCutPanels(printCutResult.panels, printCutSourceUrl);
                        }
                      }}
                      className="w-full py-2 px-3 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Scissors className="w-4 h-4" />
                      Gerar Corte Automático ({printCutResult.panels.length} adesivos)
                    </button>
                  </>
                )}
              </div>
            )}

            <div className="p-2 rounded border border-hairline text-[10px] text-subtle leading-relaxed">
              <strong>Precisão real:</strong> fixe a webcam perfeitamente paralela (90°) acima da mesa, calibre a borda na aba Chapa 2D e faça um <strong>Enquadrar (Frame)</strong> rápido antes de disparar o corte definitivo.
            </div>
          </>
        ) : (
          <>
            {/* Station Identity (Multi-Instance Independence) */}
            <div className="p-2.5 rounded-lg border border-hairline surface-elevated space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted flex items-center gap-1.5">
                  <Tv className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Esta Estação (Independente)
                </span>
                <span className="font-mono text-[10px] text-subtle">{instanceId.slice(0, 8)}</span>
              </div>
              <input
                type="text"
                value={instanceLabel}
                onChange={(e) => onChangeInstanceLabel(e.target.value)}
                maxLength={50}
                placeholder="Ex.: Oficina TTC 450 Pro"
                className="w-full px-2 py-1.5 rounded border border-hairline surface-panel text-xs"
              />
              <p className="text-[10px] text-subtle leading-relaxed">
                Cada computador ou aba funciona de forma 100% independente: você pode cortar aqui e abrir outro projeto em outro PC com o mesmo login.
              </p>
            </div>

            {/* Live Broadcast Controls */}
            <div className="p-3 rounded-lg border border-hairline surface-elevated space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Link de Monitoramento Remoto
                </span>
                {isBroadcasting && (
                  <span className="text-[10px] font-mono text-emerald-400 flex items-center gap-1">
                    <Eye className="w-3 h-3" />
                    {broadcastViewers}
                  </span>
                )}
              </div>

              <p className="text-[11px] text-muted leading-relaxed">
                Transmite a câmera ao vivo (ou o canvas 2D se não houver webcam conectada) junto com o status da máquina, coordenadas X/Y/Z e progresso do corte para acompanhar de qualquer lugar.
              </p>

              {!isBroadcasting ? (
                <button
                  type="button"
                  onClick={onStartBroadcast}
                  className="w-full py-2 rounded-lg btn-accent font-semibold flex items-center justify-center gap-1.5"
                >
                  <Radio className="w-4 h-4" />
                  Iniciar Transmissão & Gerar Link
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onStopBroadcast}
                  className="w-full py-2 rounded-lg border border-red-500/40 bg-red-500/15 text-red-400 hover:bg-red-500/25 font-semibold flex items-center justify-center gap-1.5"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Encerrar Transmissão Ao Vivo
                </button>
              )}

              {broadcastError && (
                <div className="p-2 rounded border border-red-500/40 bg-red-500/10 text-red-300 text-[11px]">
                  {broadcastError}
                </div>
              )}

              {isBroadcasting && broadcastShareUrl && (
                <div className="space-y-1.5 pt-1 border-t border-hairline">
                  <span className="text-[10px] uppercase tracking-wider text-muted block">
                    Link Seguro (acesso de celular ou outro PC)
                  </span>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      readOnly
                      value={broadcastShareUrl}
                      className="flex-1 min-w-0 px-2 py-1.5 rounded border border-hairline surface-panel text-[10px] font-mono text-muted"
                    />
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="px-2.5 py-1.5 rounded border border-hairline surface-panel hover:border-[var(--accent)] flex items-center gap-1 shrink-0"
                    >
                      {copied ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                  <a
                    href={broadcastShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline"
                  >
                    <ExternalLink className="w-3 h-3" />
                    Testar link de monitoramento em nova aba
                  </a>
                </div>
              )}
            </div>

            {/* Other Computers Running Under Same Account */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted flex items-center gap-1.5">
                  <Wifi className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Outras Máquinas na Minha Conta
                </span>
                {isSignedIn && (
                  <button
                    type="button"
                    onClick={onRefreshMySessions}
                    className="text-[11px] text-muted hover:text-[var(--text-primary)] flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Buscar
                  </button>
                )}
              </div>

              {!isSignedIn ? (
                <div className="p-2.5 rounded-lg border border-hairline text-[11px] text-muted">
                  Faça login na sua conta para descobrir automaticamente cortes em andamento em outros computadores com o mesmo login.
                </div>
              ) : otherInstances.length === 0 ? (
                <div className="p-2.5 rounded-lg border border-hairline text-[11px] text-muted">
                  Nenhuma outra estação transmitindo agora. Quando iniciar uma transmissão em outro PC com esta conta, ela aparecerá aqui para assistir em mini-tela (PiP) enquanto você cria outro projeto.
                </div>
              ) : (
                <div className="space-y-2">
                  {otherInstances.map((sess) => {
                    const isWatching = watchingSessionId === sess.id;
                    return (
                      <div
                        key={sess.id}
                        className="p-2.5 rounded-lg border border-hairline surface-elevated space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold truncate">{sess.instanceLabel}</div>
                            <div className="text-[10px] text-muted truncate">
                              {sess.machineName} · {sess.projectName}
                            </div>
                          </div>
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-mono text-[10px] shrink-0">
                            {sess.status}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => (isWatching ? onStopWatchingSession() : onWatchSession(sess))}
                            className={`flex-1 py-1.5 px-2 rounded text-[11px] font-semibold flex items-center justify-center gap-1 ${
                              isWatching
                                ? 'border border-red-500/40 bg-red-500/15 text-red-400'
                                : 'btn-accent'
                            }`}
                          >
                            <MonitorPlay className="w-3.5 h-3.5" />
                            {isWatching ? 'Fechar Mini-Tela' : 'Assistir Ao Vivo (PiP)'}
                          </button>
                          <a
                            href={`${window.location.origin}/?monitor=${encodeURIComponent(sess.id)}&k=${encodeURIComponent(sess.shareToken)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 rounded border border-hairline surface-panel text-muted hover:text-[var(--text-primary)]"
                            title="Abrir monitor em nova aba"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
