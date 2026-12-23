import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Grid, Layers, Loader2, Upload, X } from 'lucide-react';
import { CadPanel, SheetConfig } from '../types/cad';
import { Mesh3DData, Vec3 } from '../engine/threeMfParser';
import {
  buildDemoMesh3D,
  MeshSliceResult,
  SliceMode3D,
} from '../engine/meshSlicer3DEngine';
import { runSliceMesh3DAsync } from '../engine/cadWorkerClient';

interface MeshSlicerModalProps {
  open: boolean;
  onClose: () => void;
  initialMesh?: Mesh3DData | null;
  materialThicknessMm: number;
  sheetConfig: SheetConfig;
  onApplySlicedPanels: (result: MeshSliceResult, projectName: string) => void;
}

const DEMO_MESHES: Array<{ id: 'vase' | 'sphere' | 'heart' | 'torus'; label: string; desc: string }> = [
  { id: 'vase', label: 'Vaso', desc: 'Escultura curva' },
  { id: 'sphere', label: 'Esfera', desc: 'Luminária / Globo' },
  { id: 'heart', label: 'Coração', desc: 'Presente / Relevo' },
  { id: 'torus', label: 'Toroide', desc: 'Escultura anelar' },
];

function parseSimpleStl(buffer: ArrayBuffer, name: string): Mesh3DData | null {
  const bytes = new Uint8Array(buffer);
  const textSample = new TextDecoder().decode(bytes.slice(0, Math.min(256, bytes.length)));
  const vertices: Vec3[] = [];
  const triangles: Array<[number, number, number]> = [];

  if (textSample.trim().startsWith('solid') && textSample.includes('facet')) {
    const text = new TextDecoder().decode(buffer);
    const re = /vertex\s+([+-]?\d*\.?\d+(?:e[+-]?\d+)?)\s+([+-]?\d*\.?\d+(?:e[+-]?\d+)?)\s+([+-]?\d*\.?\d+(?:e[+-]?\d+)?)/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      vertices.push({ x: Number(m[1]), y: Number(m[2]), z: Number(m[3]) });
      if (vertices.length % 3 === 0) {
        const n = vertices.length;
        triangles.push([n - 3, n - 2, n - 1]);
      }
    }
  } else if (buffer.byteLength >= 84) {
    const dv = new DataView(buffer);
    const triCount = dv.getUint32(80, true);
    if (84 + triCount * 50 <= buffer.byteLength) {
      let off = 84;
      for (let i = 0; i < Math.min(triCount, 30000); i++) {
        off += 12; // skip normal
        const base = vertices.length;
        for (let v = 0; v < 3; v++) {
          vertices.push({
            x: dv.getFloat32(off, true),
            y: dv.getFloat32(off + 4, true),
            z: dv.getFloat32(off + 8, true),
          });
          off += 12;
        }
        triangles.push([base, base + 1, base + 2]);
        off += 2; // attribute byte count
      }
    }
  }

  if (triangles.length === 0) return null;
  return { id: `stl-${Date.now()}`, name, vertices, triangles };
}

function parseSimpleObj(text: string, name: string): Mesh3DData | null {
  const vertices: Vec3[] = [];
  const triangles: Array<[number, number, number]> = [];
  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('v ')) {
      const parts = line.split(/\s+/);
      if (parts.length >= 4) {
        vertices.push({ x: Number(parts[1]), y: Number(parts[2]), z: Number(parts[3]) });
      }
    } else if (line.startsWith('f ')) {
      const idx = line
        .split(/\s+/)
        .slice(1)
        .map((tok) => parseInt(tok.split('/')[0], 10) - 1)
        .filter((n) => Number.isFinite(n) && n >= 0 && n < vertices.length);
      for (let i = 1; i + 1 < idx.length; i++) {
        triangles.push([idx[0], idx[i], idx[i + 1]]);
      }
    }
  }
  if (triangles.length === 0) return null;
  return { id: `obj-${Date.now()}`, name, vertices, triangles };
}

const MiniSliceSvg: React.FC<{ panel: CadPanel }> = ({ panel }) => {
  const pad = Math.max(panel.widthMm, panel.heightMm) * 0.08;
  const vw = Math.max(1, panel.widthMm + pad * 2);
  const vh = Math.max(1, panel.heightMm + pad * 2);
  return (
    <svg
      viewBox={`${-pad} ${-pad} ${vw} ${vh}`}
      className="h-14 w-full"
      preserveAspectRatio="xMidYMid meet"
    >
      {panel.paths.map((p) => {
        if (p.points.length < 2) return null;
        const d =
          p.points.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ') +
          (p.closed ? ' Z' : '');
        return (
          <path
            key={p.id}
            d={d}
            fill="none"
            stroke={p.role === 'cut' ? '#fb7185' : '#38bdf8'}
            strokeWidth={Math.max(0.6, Math.max(vw, vh) * 0.018)}
          />
        );
      })}
    </svg>
  );
};

export const MeshSlicerModal: React.FC<MeshSlicerModalProps> = ({
  open,
  onClose,
  initialMesh,
  materialThicknessMm,
  sheetConfig,
  onApplySlicedPanels,
}) => {
  const [selectedDemo, setSelectedDemo] = useState<'vase' | 'sphere' | 'heart' | 'torus'>('vase');
  const [customMesh, setCustomMesh] = useState<Mesh3DData | null>(initialMesh ?? null);
  const [mode, setMode] = useState<SliceMode3D>('waffle');
  const [targetHeightMm, setTargetHeightMm] = useState(90);
  const [waffleCountX, setWaffleCountX] = useState(4);
  const [waffleCountY, setWaffleCountY] = useState(4);
  const [addDowelHoles, setAddDowelHoles] = useState(true);
  const [engraveIndexLabels, setEngraveIndexLabels] = useState(true);
  const [slicing, setSlicing] = useState(false);
  const [previewResult, setPreviewResult] = useState<MeshSliceResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialMesh) {
      setCustomMesh(initialMesh);
    }
  }, [initialMesh]);

  const activeMesh = useMemo(() => {
    if (customMesh) return customMesh;
    return buildDemoMesh3D(selectedDemo, 100);
  }, [customMesh, selectedDemo]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSlicing(true);
    setErrorMsg(null);
    runSliceMesh3DAsync(activeMesh, {
      mode,
      materialThicknessMm: materialThicknessMm || 3,
      targetHeightMm,
      waffleCountX,
      waffleCountY,
      addDowelHoles,
      engraveIndexLabels,
      sheetConfig,
    })
      .then((res) => {
        if (!cancelled) {
          setPreviewResult(res);
          setSlicing(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Erro ao fatiar malha 3D.');
          setSlicing(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    open,
    activeMesh,
    mode,
    materialThicknessMm,
    targetHeightMm,
    waffleCountX,
    waffleCountY,
    addDowelHoles,
    engraveIndexLabels,
    sheetConfig,
  ]);

  if (!open) return null;

  const handleFileUpload = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    try {
      const lower = file.name.toLowerCase();
      let mesh: Mesh3DData | null = null;
      if (lower.endsWith('.stl')) {
        const buf = await file.arrayBuffer();
        mesh = parseSimpleStl(buf, file.name.replace(/\.stl$/i, ''));
      } else if (lower.endsWith('.obj')) {
        const txt = await file.text();
        mesh = parseSimpleObj(txt, file.name.replace(/\.obj$/i, ''));
      } else {
        setErrorMsg('Use arquivos .STL ou .OBJ neste fatiador (ou selecione um modelo demo acima).');
      }
      if (mesh) {
        setCustomMesh(mesh);
        setErrorMsg(null);
      } else if (lower.endsWith('.stl') || lower.endsWith('.obj')) {
        setErrorMsg('Não foi possível ler triângulos válidos do arquivo 3D.');
      }
    } catch {
      setErrorMsg('Falha ao ler arquivo 3D selecionado.');
    }
    ev.target.value = '';
  };

  const handleApply = () => {
    if (!previewResult || previewResult.panels.length === 0) return;
    const label = `${activeMesh.name} (${mode === 'waffle' ? 'Waffle' : 'Camadas'})`;
    onApplySlicedPanels(previewResult, label);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-xl border border-edge bg-panel text-ink shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between border-b border-edge bg-surface px-4 py-3">
          <div className="flex items-center gap-2">
            <Box className="h-4 w-4 text-amber-400" />
            <div>
              <h2 className="text-sm font-semibold">Fatiador 3D para Laser (Camadas & Waffle)</h2>
              <p className="text-[11px] text-subtle">
                Converte STL/OBJ ou esculturas demo em peças cortáveis com encaixes reais e prévia 3D
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-subtle hover:bg-panel hover:text-ink"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {DEMO_MESHES.map((demo) => {
              const active = !customMesh && selectedDemo === demo.id;
              return (
                <button
                  key={demo.id}
                  type="button"
                  onClick={() => {
                    setCustomMesh(null);
                    setSelectedDemo(demo.id);
                  }}
                  className={`rounded-lg border px-3 py-1.5 text-left transition ${
                    active
                      ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                      : 'border-edge bg-surface text-subtle hover:text-ink'
                  }`}
                >
                  <div className="text-xs font-semibold">{demo.label}</div>
                  <div className="text-[10px] opacity-75">{demo.desc}</div>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-edge bg-surface px-3 py-2 text-xs hover:bg-edge/40"
            >
              <Upload className="h-3.5 w-3.5 text-sky-400" />
              Carregar .STL / .OBJ
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".stl,.obj"
              className="hidden"
              onChange={handleFileUpload}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode('stacked')}
              className={`flex items-center justify-center gap-2 rounded-lg border py-2 text-xs font-semibold ${
                mode === 'stacked'
                  ? 'border-sky-500 bg-sky-500/20 text-sky-200'
                  : 'border-edge bg-surface text-subtle hover:text-ink'
              }`}
            >
              <Layers className="h-4 w-4" />
              Camadas Empilhadas (Z)
            </button>
            <button
              type="button"
              onClick={() => setMode('waffle')}
              className={`flex items-center justify-center gap-2 rounded-lg border py-2 text-xs font-semibold ${
                mode === 'waffle'
                  ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                  : 'border-edge bg-surface text-subtle hover:text-ink'
              }`}
            >
              <Grid className="h-4 w-4" />
              Grade Waffle (X/Y)
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-lg border border-edge bg-surface/60 p-3 text-[11px]">
            <label className="flex flex-col gap-1 text-subtle">
              Altura Alvo (mm)
              <input
                type="number"
                min={30}
                max={300}
                value={targetHeightMm}
                onChange={(e) => setTargetHeightMm(Math.max(30, Number(e.target.value) || 90))}
                className="rounded border border-edge bg-panel px-2 py-1 text-xs font-mono text-ink"
              />
            </label>
            <label className="flex flex-col gap-1 text-subtle">
              Espessura (mm)
              <input
                type="number"
                value={materialThicknessMm}
                disabled
                className="rounded border border-edge bg-panel/60 px-2 py-1 text-xs font-mono text-subtle"
              />
            </label>
            {mode === 'waffle' ? (
              <>
                <label className="flex flex-col gap-1 text-subtle">
                  Costelas X
                  <input
                    type="number"
                    min={2}
                    max={12}
                    value={waffleCountX}
                    onChange={(e) => setWaffleCountX(Math.max(2, Math.min(12, Number(e.target.value) || 4)))}
                    className="rounded border border-edge bg-panel px-2 py-1 text-xs font-mono text-ink"
                  />
                </label>
                <label className="flex flex-col gap-1 text-subtle">
                  Costelas Y
                  <input
                    type="number"
                    min={2}
                    max={12}
                    value={waffleCountY}
                    onChange={(e) => setWaffleCountY(Math.max(2, Math.min(12, Number(e.target.value) || 4)))}
                    className="rounded border border-edge bg-panel px-2 py-1 text-xs font-mono text-ink"
                  />
                </label>
              </>
            ) : (
              <label className="col-span-2 flex items-center gap-2 pt-4 text-xs text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={addDowelHoles}
                  onChange={(e) => setAddDowelHoles(e.target.checked)}
                  className="accent-sky-500"
                />
                Furos Guia Ø3.2mm (p/ cavilha/vareta)
              </label>
            )}
            <label className="col-span-2 flex items-center gap-2 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={engraveIndexLabels}
                onChange={(e) => setEngraveIndexLabels(e.target.checked)}
                className="accent-amber-500"
              />
              Gravar numeração de montagem (1..N / X1..Yn)
            </label>
          </div>

          <div className="rounded-lg border border-edge bg-surface/40 p-3">
            <div className="mb-2 flex items-center justify-between text-[11px]">
              <span className="font-semibold text-ink">
                Prévia das Fatias ({activeMesh.name})
              </span>
              {slicing ? (
                <span className="inline-flex items-center gap-1 text-amber-300">
                  <Loader2 className="h-3 w-3 animate-spin" /> Fatiando no Worker...
                </span>
              ) : previewResult ? (
                <span className="font-mono text-subtle">
                  {previewResult.slicesCount} peça(s) · {previewResult.dimensionsMm.w.toFixed(0)}×{previewResult.dimensionsMm.d.toFixed(0)}×{previewResult.dimensionsMm.h.toFixed(0)} mm
                </span>
              ) : null}
            </div>

            {previewResult && (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {previewResult.panels.slice(0, 6).map((p) => (
                  <div key={p.id} className="rounded border border-edge bg-panel p-1.5 text-center">
                    <MiniSliceSvg panel={p} />
                    <div className="truncate text-[10px] text-subtle">{p.label}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {errorMsg && (
            <p className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {errorMsg}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-edge bg-surface px-4 py-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-edge px-3 py-1.5 text-xs hover:bg-panel"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={slicing || !previewResult || previewResult.panels.length === 0}
            className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-40"
          >
            Aplicar Fatias no Projeto
          </button>
        </div>
      </div>
    </div>
  );
};
