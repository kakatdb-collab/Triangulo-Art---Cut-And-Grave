import { CadPanel, CutLayerConfig, MachineProfile, ScrapFreeZone, SheetConfig } from '../types/cad';
import { packPanelsTrueShape } from '../engine/trueShapeNester';
import { Mesh3DData } from '../engine/threeMfParser';
import { MeshSliceOptions, sliceMesh3DToLaserPanels } from '../engine/meshSlicer3DEngine';
import { validatePanels } from '../engine/validator';
import { generateGCodeProgram } from '../engine/exporters';

export type CadWorkerRequest =
  | {
      id: number;
      type: 'true-shape-nest';
      payload: {
        panels: CadPanel[];
        sheet: SheetConfig;
        scrapZones?: ScrapFreeZone[];
      };
    }
  | {
      id: number;
      type: 'slice-mesh-3d';
      payload: {
        mesh: Mesh3DData;
        options: MeshSliceOptions;
      };
    }
  | {
      id: number;
      type: 'validate-panels';
      payload: {
        panels: CadPanel[];
        machine: MachineProfile;
        materialThicknessMm: number;
        materialKerfMm: number;
        sheetConfig?: SheetConfig;
      };
    }
  | {
      id: number;
      type: 'generate-gcode';
      payload: {
        panels: CadPanel[];
        layers: CutLayerConfig[];
        machine: MachineProfile;
        options?: Parameters<typeof generateGCodeProgram>[3];
      };
    };

export type CadWorkerResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

self.onmessage = (ev: MessageEvent<CadWorkerRequest>) => {
  const req = ev.data;
  try {
    let result: unknown;
    switch (req.type) {
      case 'true-shape-nest':
        result = packPanelsTrueShape(req.payload.panels, req.payload.sheet, {
          scrapZones: req.payload.scrapZones,
        });
        break;
      case 'slice-mesh-3d':
        result = sliceMesh3DToLaserPanels(req.payload.mesh, req.payload.options);
        break;
      case 'validate-panels':
        result = validatePanels(
          req.payload.panels,
          { thicknessMm: req.payload.materialThicknessMm, kerfMm: req.payload.materialKerfMm } as Parameters<typeof validatePanels>[1],
          req.payload.machine,
          req.payload.sheetConfig
        );
        break;
      case 'generate-gcode':
        result = generateGCodeProgram(
          req.payload.panels,
          req.payload.layers,
          req.payload.machine,
          req.payload.options
        );
        break;
      default:
        throw new Error('Operação de worker desconhecida.');
    }
    const res: CadWorkerResponse = { id: req.id, ok: true, result };
    (self as unknown as Worker).postMessage(res);
  } catch (err) {
    const res: CadWorkerResponse = {
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    (self as unknown as Worker).postMessage(res);
  }
};
