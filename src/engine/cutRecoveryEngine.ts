import { CutErrorLogEntry, MachineProfile, Point2D } from '../types/cad';

const CUT_ERROR_LOGS_STORAGE_KEY = 'cutandgrave_cut_error_logs_v1';
const MAX_SAVED_LOGS = 20;
const MAX_LOGS_WITH_FULL_GCODE = 5;

export interface ResumeGCodePlan {
  lines: string[];
  resumeSourceLineIndex: number; // 0-based index into originalLines
  resumeSourceLineNumber: number; // 1-based human line number
  actualRewindCommands: number;
  startPosMm: Point2D;
  restoredFeedMmMin: number;
  restoredSpindleS: number;
  restoredLaserMode: 'M4' | 'M3';
  resumedCommandCount: number;
  firstResumedLineText: string;
  contextBeforeLines: Array<{ lineNumber: number; text: string }>;
  contextResumeLines: Array<{ lineNumber: number; text: string }>;
}

function stripGCodeComments(raw: string): string {
  return raw.split(';')[0].replace(/\(.*?\)/g, '').trim();
}

function isExecutableLine(raw: string): boolean {
  return stripGCodeComments(raw).length > 0;
}

/**
 * Extracts the exact machine X/Y position and modal GRBL state right BEFORE `targetLineIndex`.
 */
export function scanGCodeModalStateBeforeLine(
  originalLines: string[],
  targetLineIndex: number,
  sheetHeightMm?: number
): {
  x: number;
  y: number;
  z: number;
  feedMmMin: number;
  spindleS: number;
  laserMode: 'M4' | 'M3';
  laserOn: boolean;
  airAssistOn: boolean;
  units: 'G21' | 'G20';
  coordMode: 'G90' | 'G91';
  hasG92Offset: boolean;
  sheetPosMm: Point2D;
} {
  let x = 0;
  let y = 0;
  let z = 0;
  let feedMmMin = 1200;
  let spindleS = 0;
  let lastNonZeroS = 0;
  let laserMode: 'M4' | 'M3' = 'M4';
  let laserOn = false;
  let airAssistOn = false;
  let units: 'G21' | 'G20' = 'G21';
  let coordMode: 'G90' | 'G91' = 'G90';
  let hasG92Offset = false;

  const limit = Math.max(0, Math.min(originalLines.length, targetLineIndex));
  for (let i = 0; i < limit; i++) {
    const clean = stripGCodeComments(originalLines[i]).toUpperCase();
    if (!clean) continue;

    if (/\bG20\b/.test(clean)) units = 'G20';
    if (/\bG21\b/.test(clean)) units = 'G21';
    if (/\bG91\b/.test(clean)) coordMode = 'G91';
    if (/\bG90\b/.test(clean)) coordMode = 'G90';
    if (/\bG92\b/.test(clean) && !/\bG92\.1\b/.test(clean)) {
      hasG92Offset = true;
    } else if (/\bG92\.1\b/.test(clean)) {
      hasG92Offset = false;
    }

    if (/\bM8\b/.test(clean)) airAssistOn = true;
    if (/\bM9\b/.test(clean)) airAssistOn = false;
    if (/\bM4\b/.test(clean)) {
      laserMode = 'M4';
      laserOn = true;
    } else if (/\bM3\b/.test(clean)) {
      laserMode = 'M3';
      laserOn = true;
    } else if (/\bM5\b/.test(clean)) {
      laserOn = false;
      spindleS = 0;
    }

    const fm = clean.match(/\bF(\d+(?:\.\d+)?)/);
    if (fm) {
      const fv = parseFloat(fm[1]);
      if (Number.isFinite(fv) && fv > 0) feedMmMin = fv;
    }

    const sm = clean.match(/\bS(\d+(?:\.\d+)?)/);
    if (sm) {
      const sv = parseFloat(sm[1]);
      if (Number.isFinite(sv) && sv >= 0) {
        spindleS = sv;
        if (sv > 0) lastNonZeroS = sv;
      }
    }

    const isMotion = /\b(G0|G00|G1|G01|G2|G02|G3|G03)\b/.test(clean) || /^[XYZ]/i.test(clean);
    if (isMotion) {
      const xm = clean.match(/X(-?\d+(?:\.\d+)?)/);
      const ym = clean.match(/Y(-?\d+(?:\.\d+)?)/);
      const zm = clean.match(/Z(-?\d+(?:\.\d+)?)/);
      if (xm) {
        const vx = parseFloat(xm[1]);
        if (Number.isFinite(vx)) x = coordMode === 'G91' ? x + vx : vx;
      }
      if (ym) {
        const vy = parseFloat(ym[1]);
        if (Number.isFinite(vy)) y = coordMode === 'G91' ? y + vy : vy;
      }
      if (zm) {
        const vz = parseFloat(zm[1]);
        if (Number.isFinite(vz)) z = coordMode === 'G91' ? z + vz : vz;
      }
    }
  }

  const resolvedS = spindleS > 0 ? spindleS : lastNonZeroS;
  const h = sheetHeightMm && sheetHeightMm > 0 ? sheetHeightMm : 400;
  // Convert GRBL Cartesian (+Y up from bottom-left) back to 2D Sheet SVG coordinates (+Y down from top-left)
  const sheetY = Number(Math.max(0, Math.min(h, h - y)).toFixed(2));

  return {
    x: Number(x.toFixed(3)),
    y: Number(y.toFixed(3)),
    z: Number(z.toFixed(3)),
    feedMmMin: Math.round(feedMmMin),
    spindleS: Math.round(resolvedS),
    laserMode,
    laserOn,
    airAssistOn,
    units,
    coordMode,
    hasG92Offset,
    sheetPosMm: { x: Number(Math.max(0, x).toFixed(2)), y: sheetY },
  };
}

/**
 * Finds the exact 2D sheet coordinate (mm) for a stopped G-Code line index so Canvas2D can highlight where it stopped.
 */
export function findSheetPointForGCodeLine(
  lines: string[],
  lineIndex: number,
  sheetHeightMm: number
): Point2D {
  const safeIdx = Math.max(0, Math.min(lines.length, lineIndex + 1));
  const state = scanGCodeModalStateBeforeLine(lines, safeIdx, sheetHeightMm);
  return state.sheetPosMm;
}

/**
 * Builds a 100% safe GRBL/LaserGRBL Resume G-Code program starting at `stoppedLineIndex`
 * minus `rewindLines` real executable commands.
 *
 * Guarantees:
 * - Moves rapidly (G0) with laser OFF (M5) to the exact start position before resuming
 * - Restores units (G21), coordinate mode (G90), air assist (M8 if active), feedrate (F), and laser mode (M4/M3)
 * - Ensures the very first resumed cut move carries the restored spindle power (S) and feedrate (F)
 * - Never leaves laser firing at the end (ensures M5 footer)
 */
export function buildResumeGCodeProgram(opts: {
  originalLines: string[];
  stoppedLineIndex: number;
  rewindLines: number;
  machine: MachineProfile;
  sheetHeightMm?: number;
}): ResumeGCodePlan {
  const { originalLines, machine, sheetHeightMm } = opts;
  const safeRewind = Math.max(0, Math.min(500, Math.round(opts.rewindLines)));

  // Collect indices of all real executable G-Code lines
  const execIndices: number[] = [];
  for (let i = 0; i < originalLines.length; i++) {
    if (isExecutableLine(originalLines[i])) {
      execIndices.push(i);
    }
  }

  if (execIndices.length === 0) {
    return {
      lines: ['G21', 'G90', 'M5'],
      resumeSourceLineIndex: 0,
      resumeSourceLineNumber: 1,
      actualRewindCommands: 0,
      startPosMm: { x: 0, y: 0 },
      restoredFeedMmMin: 1200,
      restoredSpindleS: 0,
      restoredLaserMode: 'M4',
      resumedCommandCount: 0,
      firstResumedLineText: '',
      contextBeforeLines: [],
      contextResumeLines: [],
    };
  }

  const clampedStoppedSrc = Math.max(0, Math.min(originalLines.length - 1, Math.round(opts.stoppedLineIndex)));
  // Find nearest executable index <= clampedStoppedSrc
  let stoppedExecPos = execIndices.findIndex((idx) => idx >= clampedStoppedSrc);
  if (stoppedExecPos < 0) stoppedExecPos = execIndices.length - 1;

  const targetExecPos = Math.max(0, stoppedExecPos - safeRewind);
  const actualRewindCommands = stoppedExecPos - targetExecPos;
  const resumeSourceLineIndex = execIndices[targetExecPos];

  // Scan modal state right BEFORE resumeSourceLineIndex
  const modal = scanGCodeModalStateBeforeLine(originalLines, resumeSourceLineIndex, sheetHeightMm);
  const cappedS = Math.max(0, Math.min(machine.sMax || 1000, modal.spindleS));

  const preamble: string[] = [
    `; === RETOMADA SEGURA DE CORTE · Cut And Grave ===`,
    `; Retomando da linha L${resumeSourceLineIndex + 1} (voltou ${actualRewindCommands} comando(s) a partir da L${clampedStoppedSrc + 1})`,
    `${modal.units} ; Unidades`,
    `G90 ; Coordenadas absolutas`,
    `M5 ; Laser DESLIGADO durante posicionamento seguro`,
    `G0 X${modal.x.toFixed(3)} Y${modal.y.toFixed(3)} ; Posiciona no ponto exato de retomada com laser desligado`,
  ];

  if (modal.airAssistOn) {
    preamble.push(`M8 ; Restaura Air Assist`);
  }
  preamble.push(`${modal.laserMode} S0 ; Prepara modo laser (${modal.laserMode}) em potencia zero`);
  if (modal.feedMmMin > 0) {
    preamble.push(`G1 F${modal.feedMmMin} ; Restaura velocidade de corte`);
  }

  // Copy remaining lines from resumeSourceLineIndex to end, ensuring the first G1 cut move carries S & F if omitted
  const tailRaw = originalLines.slice(resumeSourceLineIndex);
  let injectedFirstCutParams = false;
  const tailLines = tailRaw.map((rawLine) => {
    if (injectedFirstCutParams) return rawLine;
    const clean = stripGCodeComments(rawLine);
    if (!clean) return rawLine;
    const upper = clean.toUpperCase();
    if (/^(G1|G01)\b/.test(upper)) {
      injectedFirstCutParams = true;
      let patched = clean;
      if (!/\bS\d/.test(upper) && cappedS > 0 && modal.laserOn) {
        patched += ` S${cappedS}`;
      }
      if (!/\bF\d/.test(upper) && modal.feedMmMin > 0) {
        patched += ` F${modal.feedMmMin}`;
      }
      return patched;
    }
    if (/^(G0|G00|M3|M4|M5)\b/.test(upper)) {
      // Explicit laser/rapid command already handles power transitions cleanly
      if (/\bS\d/.test(upper)) injectedFirstCutParams = true;
    }
    return rawLine;
  });

  const combined = [...preamble, ...tailLines];
  // Guarantee M5 at the very end
  const hasTrailingM5 = tailLines
    .slice(-6)
    .some((l) => /\bM5\b/i.test(stripGCodeComments(l)));
  if (!hasTrailingM5) {
    combined.push('M5 ; Desliga laser ao concluir retomada');
  }

  // Build compact context preview around resume point
  const contextBeforeLines: Array<{ lineNumber: number; text: string }> = [];
  for (let p = Math.max(0, targetExecPos - 3); p < targetExecPos; p++) {
    const srcIdx = execIndices[p];
    contextBeforeLines.push({ lineNumber: srcIdx + 1, text: stripGCodeComments(originalLines[srcIdx]) });
  }
  const contextResumeLines: Array<{ lineNumber: number; text: string }> = [];
  for (let p = targetExecPos; p < Math.min(execIndices.length, targetExecPos + 4); p++) {
    const srcIdx = execIndices[p];
    contextResumeLines.push({ lineNumber: srcIdx + 1, text: stripGCodeComments(originalLines[srcIdx]) });
  }

  return {
    lines: combined,
    resumeSourceLineIndex,
    resumeSourceLineNumber: resumeSourceLineIndex + 1,
    actualRewindCommands,
    startPosMm: modal.sheetPosMm,
    restoredFeedMmMin: modal.feedMmMin,
    restoredSpindleS: cappedS,
    restoredLaserMode: modal.laserMode,
    resumedCommandCount: execIndices.length - targetExecPos,
    firstResumedLineText: stripGCodeComments(originalLines[resumeSourceLineIndex]),
    contextBeforeLines,
    contextResumeLines,
  };
}

export function loadCutErrorLogs(): CutErrorLogEntry[] {
  try {
    const raw = localStorage.getItem(CUT_ERROR_LOGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CutErrorLogEntry =>
        Boolean(item && typeof item.id === 'string' && typeof item.reason === 'string')
    );
  } catch {
    return [];
  }
}

function persistCutErrorLogs(logs: CutErrorLogEntry[]): CutErrorLogEntry[] {
  // Keep full G-Code lines only on the newest MAX_LOGS_WITH_FULL_GCODE entries to respect localStorage quota
  const trimmed = logs.slice(0, MAX_SAVED_LOGS).map((entry, idx) =>
    idx < MAX_LOGS_WITH_FULL_GCODE ? entry : { ...entry, gcodeLines: undefined }
  );
  try {
    localStorage.setItem(CUT_ERROR_LOGS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Fallback if G-Code program is huge: keep full G-Code only on the very latest entry
    const compact = trimmed.map((entry, idx) =>
      idx === 0 ? entry : { ...entry, gcodeLines: undefined }
    );
    try {
      localStorage.setItem(CUT_ERROR_LOGS_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      const metaOnly = trimmed.map((entry) => ({ ...entry, gcodeLines: undefined }));
      try {
        localStorage.setItem(CUT_ERROR_LOGS_STORAGE_KEY, JSON.stringify(metaOnly));
      } catch {
        // ignore storage failure
      }
    }
  }
  return trimmed;
}

export function appendCutErrorLog(
  existing: CutErrorLogEntry[],
  entry: Omit<CutErrorLogEntry, 'id' | 'timestampIso'>
): CutErrorLogEntry[] {
  const newItem: CutErrorLogEntry = {
    ...entry,
    id: `cuterr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    timestampIso: new Date().toISOString(),
  };
  return persistCutErrorLogs([newItem, ...existing]);
}

export function markCutErrorLogResumed(
  existing: CutErrorLogEntry[],
  logId: string
): CutErrorLogEntry[] {
  const next = existing.map((item) =>
    item.id === logId ? { ...item, resumedAtIso: new Date().toISOString() } : item
  );
  return persistCutErrorLogs(next);
}

export function deleteCutErrorLog(
  existing: CutErrorLogEntry[],
  logId: string
): CutErrorLogEntry[] {
  return persistCutErrorLogs(existing.filter((item) => item.id !== logId));
}

export function clearCutErrorLogs(): CutErrorLogEntry[] {
  try {
    localStorage.removeItem(CUT_ERROR_LOGS_STORAGE_KEY);
  } catch {
    // ignore
  }
  return [];
}

export function formatCutErrorLogsAsText(logs: CutErrorLogEntry[]): string {
  const header = [
    '=== CUT AND GRAVE — RELATORIO DE LOGS DE ERROS DE CORTE ===',
    `Exportado em: ${new Date().toLocaleString('pt-BR')}`,
    `Total de registros: ${logs.length}`,
    '',
  ];
  const rows = logs.map((l, idx) =>
    [
      `#${idx + 1} [${l.severity.toUpperCase()}] ${new Date(l.timestampIso).toLocaleString('pt-BR')}`,
      `  Projeto: ${l.projectName} (Chapa ${l.sheetIndex + 1})`,
      `  Maquina/Material: ${l.machineName} · ${l.materialName}`,
      `  Onde parou: Linha L${l.stoppedLineIndex + 1} de ${l.totalLines} (${l.progressPct}%)`,
      `  Posicao na chapa: X=${l.stoppedPosMm.x.toFixed(1)}mm, Y=${l.stoppedPosMm.y.toFixed(1)}mm`,
      `  Comando G-Code: ${l.stoppedLineText || '(vazio)'}`,
      `  Motivo/Erro: ${l.reason}`,
      l.resumedAtIso
        ? `  Retomado em: ${new Date(l.resumedAtIso).toLocaleString('pt-BR')}`
        : '  Status: Pendente de retomada',
      '',
    ].join('\n')
  );
  return [...header, ...rows].join('\n');
}
