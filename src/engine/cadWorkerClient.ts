import { CadPanel, CutLayerConfig, MachineProfile, ScrapFreeZone, SheetConfig } from '../types/cad';
import { packPanelsTrueShape, TrueShapeNestResult } from './trueShapeNester';
import { Mesh3DData } from './threeMfParser';
import { MeshSliceOptions, MeshSliceResult, sliceMesh3DToLaserPanels } from './meshSlicer3DEngine';
import { generateGCodeProgram } from './exporters';
import type { CadWorkerRequest, CadWorkerResponse } from '../workers/cadGeometryWorker';

let workerInstance: Worker | null = null;
let workerFailed = false;
let nextReqId = 1;
const pending = new Map<
  number,
  { resolve: (val: unknown) => void; reject: (err: Error) => void }
>();

function getWorker(): Worker | null {
  if (workerFailed) return null;
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return null;
  if (workerInstance) return workerInstance;
  try {
    const w = new Worker(new URL('../workers/cadGeometryWorker.ts', import.meta.url), {
      type: 'module',
    });
    w.onmessage = (ev: MessageEvent<CadWorkerResponse>) => {
      const msg = ev.data;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve(msg.result);
      } else {
        entry.reject(new Error(msg.error));
      }
    };
    w.onerror = () => {
      workerFailed = true;
      workerInstance = null;
      pending.forEach((p) => p.reject(new Error('Web Worker falhou — fallback síncrono ativo.')));
      pending.clear();
    };
    workerInstance = w;
    return w;
  } catch {
    workerFailed = true;
    return null;
  }
}

function callWorker<T>(req: Omit<CadWorkerRequest, 'id'>, fallback: () => T): Promise<T> {
  const w = getWorker();
  if (!w) {
    return Promise.resolve().then(fallback);
  }
  const id = nextReqId++;
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve(fallback());
    }, 15000);
    pending.set(id, {
      resolve: (val) => {
        clearTimeout(timer);
        resolve(val as T);
      },
      reject: () => {
        clearTimeout(timer);
        resolve(fallback());
      },
    });
    try {
      w.postMessage({ ...req, id } as CadWorkerRequest);
    } catch {
      clearTimeout(timer);
      pending.delete(id);
      resolve(fallback());
    }
  });
}

export function runTrueShapeNestAsync(
  panels: CadPanel[],
  sheet: SheetConfig,
  scrapZones?: ScrapFreeZone[]
): Promise<TrueShapeNestResult> {
  return callWorker(
    { type: 'true-shape-nest', payload: { panels, sheet, scrapZones } },
    () => packPanelsTrueShape(panels, sheet, { scrapZones })
  );
}

export function runSliceMesh3DAsync(
  mesh: Mesh3DData,
  options: MeshSliceOptions
): Promise<MeshSliceResult> {
  return callWorker(
    { type: 'slice-mesh-3d', payload: { mesh, options } },
    () => sliceMesh3DToLaserPanels(mesh, options)
  );
}

export function runGenerateGCodeAsync(
  panels: CadPanel[],
  layers: CutLayerConfig[],
  machine: MachineProfile,
  options?: Parameters<typeof generateGCodeProgram>[3]
) {
  return callWorker(
    { type: 'generate-gcode', payload: { panels, layers, machine, options } },
    () => generateGCodeProgram(panels, layers, machine, options)
  );
}
