import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Monitor,
  OctagonX,
  Pause,
  Play,
  RefreshCw,
  Square,
  Wifi,
} from 'lucide-react';
import {
  DETACHABLE_MODULE_MAP,
  DetachableModuleId,
  DualMonitorSnapshot,
  dualMonitorSync,
} from '../engine/dualMonitorSync';
import { computeLaserRecommendation } from '../engine/laserAdvisor';
import { Viewport3D } from './Viewport3D';
import { Canvas2DViewport } from './Canvas2DViewport';
import { GCodeSimulatorViewport } from './GCodeSimulatorViewport';
import { CutsLayersBar } from './CutsLayersBar';

interface DetachedModuleScreenProps {
  moduleId: DetachableModuleId;
}

export const DetachedModuleScreen: React.FC<DetachedModuleScreenProps> = ({ moduleId }) => {
  const meta = DETACHABLE_MODULE_MAP[moduleId];
  const [snapshot, setSnapshot] = useState<DualMonitorSnapshot | null>(() =>
    dualMonitorSync.readCachedSnapshot()
  );
  const [lastSyncAt, setLastSyncAt] = useState<number>(() => Date.now());

  useEffect(() => {
    document.title = `${meta.label} · Cut And Grave (2º Monitor)`;
  }, [meta.label]);

  useEffect(() => {
    const unsub = dualMonitorSync.subscribeSnapshots((snap) => {
      setSnapshot(snap);
      setLastSyncAt(Date.now());
    });
    dualMonitorSync.sendAction({ type: 'sync_request', fromModule: moduleId });

    // Re-request snapshot if tab wakes up or hasn't received live broadcast yet
    const retryTimer = window.setInterval(() => {
      dualMonitorSync.sendAction({ type: 'sync_request', fromModule: moduleId });
    }, 3500);

    return () => {
      unsub();
      window.clearInterval(retryTimer);
    };
  }, [moduleId]);

  // Apply synced theme onto document root so colors match Monitor 1 identically
  useEffect(() => {
    const activeTheme = snapshot?.theme ?? 'cad-dark';
    document.documentElement.setAttribute('data-theme', activeTheme);
    if (activeTheme === 'drafting-light') {
      document.documentElement.classList.remove('dark');
    } else {
      document.documentElement.classList.add('dark');
    }
  }, [snapshot?.theme]);

  const recommendation = useMemo(() => {
    if (!snapshot) return null;
    return computeLaserRecommendation({
      machine: snapshot.machine,
      material: snapshot.material,
      mode: snapshot.laserPresetMode,
      context: {
        hasVectorArtwork: snapshot.artworkElements.length > 0,
        hasSmallText: snapshot.textElements.some((t) => t.heightMm < 14),
        hasIntricatePattern: snapshot.panels.some((p) => p.paths.length > 10),
      },
    });
  }, [snapshot]);

  const isCutting = Boolean(
    snapshot?.machineState.jobRunning || snapshot?.machineState.jobPaused
  );
  const isPaused = Boolean(snapshot?.machineState.jobPaused);

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col surface-app">
      {/* Compact Standardized 2nd Monitor Header */}
      <header className="h-11 shrink-0 px-3.5 border-b border-hairline surface-panel flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-md bg-[var(--accent-soft)] border border-[var(--accent)]/30 flex items-center justify-center shrink-0">
            <Monitor className="w-3.5 h-3.5 text-[var(--accent)]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                {meta.label}
              </span>
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-hairline text-muted whitespace-nowrap">
                2º Monitor
              </span>
            </div>
            {snapshot && (
              <p className="text-[10px] text-subtle truncate">
                {snapshot.projectName} · {snapshot.material.name} ({snapshot.material.thicknessMm} mm)
              </p>
            )}
          </div>
        </div>

        {/* Live Cut Controls mirrored onto Monitor 2 when machine is active */}
        <div className="flex items-center gap-2 shrink-0">
          {isCutting && (
            <div className="flex items-center gap-1.5 pr-2 border-r border-hairline">
              <button
                type="button"
                onClick={() =>
                  dualMonitorSync.sendAction({
                    type: isPaused ? 'resume_job' : 'pause_job',
                  })
                }
                className="h-7 px-2.5 rounded-md text-[11px] font-medium border border-amber-500/40 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 inline-flex items-center gap-1 whitespace-nowrap"
              >
                {isPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                {isPaused ? 'Retomar' : 'Pausar'}
              </button>
              <button
                type="button"
                onClick={() => dualMonitorSync.sendAction({ type: 'cancel_job' })}
                className="h-7 px-2.5 rounded-md text-[11px] font-medium border border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-500/20 inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Square className="w-3 h-3" />
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => dualMonitorSync.sendAction({ type: 'emergency_stop' })}
                className="h-7 px-2.5 rounded-md text-[11px] font-semibold bg-red-600 hover:bg-red-700 text-white inline-flex items-center gap-1 whitespace-nowrap"
              >
                <OctagonX className="w-3 h-3" />
                Parar
              </button>
            </div>
          )}

          <span className="text-[11px] text-muted hidden md:inline-flex items-center gap-1.5 whitespace-nowrap">
            <Wifi className="w-3.5 h-3.5 text-emerald-400" />
            Sincronizado {new Date(lastSyncAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </span>

          <button
            type="button"
            onClick={() =>
              dualMonitorSync.sendAction({ type: 'sync_request', fromModule: moduleId })
            }
            title="Forçar sincronização com a janela principal"
            className="h-7 px-2 rounded-md border border-hairline surface-elevated hover:border-[var(--border-strong)] text-xs text-muted hover:text-[var(--text-primary)] inline-flex items-center gap-1 transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            <span className="hidden sm:inline">Sincronizar</span>
          </button>
        </div>
      </header>

      {/* Main Synced Module Viewport */}
      <main className="flex-1 min-h-0 relative overflow-hidden">
        {!snapshot ? (
          <div className="h-full w-full flex flex-col items-center justify-center p-6 text-center gap-3">
            <Monitor className="w-10 h-10 text-subtle" />
            <div className="space-y-1 max-w-md">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Aguardando dados da janela principal do Cut And Grave…
              </p>
              <p className="text-xs text-muted">
                Mantenha a janela principal aberta no Monitor 1. Este painel sincroniza automaticamente em tempo real.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                dualMonitorSync.sendAction({ type: 'sync_request', fromModule: moduleId })
              }
              className="h-8 px-3.5 rounded-md btn-accent text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reconectar agora
            </button>
          </div>
        ) : moduleId === '3d' ? (
          <Viewport3D
            panels={snapshot.panels}
            material={snapshot.material}
            fitMode={snapshot.fitMode}
            kerfCompensation={snapshot.kerfCompensation}
            theme={snapshot.theme}
            boxDims={snapshot.boxDims}
            selectedPanelId={snapshot.selectedPanelId}
            onSelectPanel={(panelId) =>
              dualMonitorSync.sendAction({ type: 'select_panel', panelId })
            }
            onUpdatePanel3D={(panelId, transform3D) =>
              dualMonitorSync.sendAction({ type: 'update_panel_3d', panelId, transform3D })
            }
          />
        ) : moduleId === '2d' ? (
          <Canvas2DViewport
            panels={snapshot.activeSheetPanels}
            allPanelsCountBySheet={snapshot.allPanelsCountBySheet}
            textElements={snapshot.textElements}
            artworkElements={snapshot.artworkElements}
            layers={snapshot.layers}
            machine={snapshot.machine}
            sheetConfig={snapshot.sheetConfig}
            activeSheetIndex={snapshot.activeSheetIndex}
            sheetCount={snapshot.sheetCount}
            onSelectSheet={(sheetIndex) =>
              dualMonitorSync.sendAction({ type: 'select_sheet', sheetIndex })
            }
            onAddSheet={() => {}}
            onRepackSheets={() => {}}
            issues={[]}
            focusedIssueId={null}
            lightweightMode={false}
            theme={snapshot.theme}
            machineState={snapshot.machineState}
            selectedPanelId={snapshot.selectedPanelId}
            onSelectPanel={(panelId) =>
              dualMonitorSync.sendAction({ type: 'select_panel', panelId })
            }
            gcodeProgram={snapshot.gcodeProgram}
          />
        ) : moduleId === 'gcode' ? (
          <GCodeSimulatorViewport
            program={snapshot.gcodeProgram}
            machine={snapshot.machine}
            theme={snapshot.theme}
            machineState={snapshot.machineState}
            activeCutProgram={snapshot.activeCutProgram}
            activeCutSheetIndex={snapshot.activeCutSheetIndex}
            liveCutMeta={snapshot.liveCutMeta}
            sheetCount={snapshot.sheetCount}
            activeSheetIndex={snapshot.activeSheetIndex}
            sheetPanelCounts={snapshot.allPanelsCountBySheet}
            completedSheetIndices={snapshot.completedSheetIndices}
            onSelectSheet={(sheetIndex) =>
              dualMonitorSync.sendAction({ type: 'select_sheet', sheetIndex })
            }
            remoteStationName={snapshot.remoteStationName}
          />
        ) : moduleId === 'layers' && recommendation ? (
          <div className="h-full overflow-y-auto p-4 max-w-3xl mx-auto">
            <CutsLayersBar
              layers={snapshot.layers}
              machine={snapshot.machine}
              material={snapshot.material}
              laserPresetMode={snapshot.laserPresetMode}
              recommendation={recommendation}
              onSelectPresetMode={(mode) =>
                dualMonitorSync.sendAction({ type: 'select_preset_mode', mode })
              }
              onOpenMachineSetup={() => {}}
              onUpdateLayer={(layerId, patch) =>
                dualMonitorSync.sendAction({ type: 'update_layer', layerId, patch })
              }
            />
          </div>
        ) : (
          /* Camera Monitor 2 View */
          <div className="h-full w-full flex flex-col items-center justify-center p-4 bg-black/95">
            {snapshot.cameraFrameDataUrl ? (
              <div className="relative w-full h-full flex items-center justify-center">
                <img
                  src={snapshot.cameraFrameDataUrl}
                  alt="Câmera da máquina laser ao vivo"
                  className="max-w-full max-h-full object-contain rounded-lg border border-white/10"
                />
                {snapshot.cameraSourceLabel && (
                  <div className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-black/75 border border-white/15 text-[11px] font-medium text-white flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>{snapshot.cameraSourceLabel}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-center space-y-2 max-w-sm">
                <Camera className="w-10 h-10 text-zinc-500 mx-auto" />
                <p className="text-sm font-semibold text-zinc-200">
                  Câmera da máquina sem transmissão ativa
                </p>
                <p className="text-xs text-zinc-400">
                  Ative a câmera física da laser na janela principal (ou conecte-se ao PC remoto com câmera) para acompanhar a imagem aqui em tela cheia.
                </p>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
