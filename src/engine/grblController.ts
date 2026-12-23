import { GRBL_ALARM_DICT, GRBL_ERROR_DICT } from '../data/presets';
import { buildDefaultVirtualEeprom } from '../data/grblEepromCatalog';
import {
  ConsoleLogEntry,
  DetectedHardwareInfo,
  GrblMachineState,
  LaserFrameMode,
  MachineProfile,
  Point2D,
  StartFromMode,
} from '../types/cad';
import { identifyUsbChip, parseGrblProbeResponses } from './machineAutoDetect';
import { computeConvexHull2D } from './webcamHomography';

type StateListener = (state: GrblMachineState) => void;
type LogListener = (entry: ConsoleLogEntry) => void;
type EepromListener = (eeprom: Record<number, number>) => void;
type HardwareSyncListener = (info: GrblHardwareSyncInfo) => void;

export interface GrblHardwareSyncInfo {
  portLabel: string;
  chipName: string;
  baudRate: number;
  firmwareName?: string;
  detectedModelName?: string;
  matchedPresetId?: string;
  stepsPerMmX?: number; // $100
  stepsPerMmY?: number; // $101
  bedWidthMm?: number; // $130
  bedHeightMm?: number; // $131
  zTravelMm?: number; // $132
  sMax?: number; // $30
  laserModeEnabled?: boolean; // $32=1
  maxRateX?: number; // $110
  maxRateY?: number; // $111
  accelX?: number; // $120
  softLimitsEnabled?: boolean; // $20=1
  hardLimitsEnabled?: boolean; // $21=1
  homingEnabled?: boolean; // $22=1
  homingDirMask?: number; // $23
  autoHomed: boolean;
  autoHomeNote?: string;
  eeprom: Record<number, number>;
  detected: DetectedHardwareInfo;
}

export interface StartJobOptions {
  machine?: MachineProfile;
  startFrom?: StartFromMode;
  allowOutOfBounds?: boolean;
}

export interface LastJobStopInfo {
  sourceLineIndex: number;
  execLineIndex: number;
  totalExecLines: number;
  lineText: string;
  wposMm: Point2D;
  reason: string;
  severity: 'alarm' | 'error' | 'cancelled' | 'disconnected';
  timestampIso: string;
}

export interface StartJobResult {
  ok: boolean;
  error?: string;
  stopInfo?: LastJobStopInfo;
}

interface SerialPortFilter {
  usbVendorId?: number;
  usbProductId?: number;
}

interface SerialPortLike {
  open(options: { baudRate: number; bufferSize?: number }): Promise<void>;
  close(): Promise<void>;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}

type NavigatorWithSerial = Omit<Navigator, 'serial'> & {
  serial?: {
    requestPort(options?: { filters?: SerialPortFilter[] }): Promise<SerialPortLike>;
    getPorts?(): Promise<SerialPortLike[]>;
    addEventListener?(type: string, listener: EventListener): void;
    removeEventListener?(type: string, listener: EventListener): void;
  };
};

interface InFlightLine {
  bytes: number;
  cmd: string;
  sourceLineIdx: number;
  executableIndex: number;
  allowUnsupportedError: boolean;
  resolveAck?: (ok: boolean, errorCode?: number) => void;
}

// Known USB-to-UART chip Vendor IDs used on GRBL / grblHAL / FluidNC / MKS / Arduino laser boards
const KNOWN_GRBL_USB_VIDS: number[] = [
  0x1a86, // WCH CH340 / CH341 (TwoTrees, MKS DLC32, Sculpfun, Ortur, Atomstack)
  0x10c4, // Silicon Labs CP210x (ESP32 / FluidNC / MKS)
  0x0403, // FTDI FT232R
  0x303a, // Espressif ESP32-S2/S3/C3 native USB
  0x0483, // STMicroelectronics STM32 (Ortur / xTool / grblHAL)
  0x2341, // Arduino Official
  0x2a03, // Arduino.org
  0x2e8a, // Raspberry Pi RP2040 / Pico
  0x16c0, // V-USB / Teensy
];

const KNOWN_GRBL_USB_FILTERS: SerialPortFilter[] = KNOWN_GRBL_USB_VIDS.map((usbVendorId) => ({
  usbVendorId,
}));

// Strictly under GRBL 1.1's 128-byte UART RX buffer (LaserGRBL character-counting safe limit)
const GRBL_SAFE_RX_BYTES = 96;
const GRBL_MAX_INFLIGHT_LINES = 5;

function nowTime(): string {
  return new Date().toLocaleTimeString('pt-BR', { hour12: false });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => window.setTimeout(r, ms));
}

export function translateGrblResponse(raw: string): string | undefined {
  const alarmMatch = raw.match(/ALARM:(\d+)/i);
  if (alarmMatch) {
    const code = parseInt(alarmMatch[1], 10);
    const info = GRBL_ALARM_DICT[code];
    if (info) return `${info.title} — ${info.solution}`;
    return `Alarme GRBL #${code}: verifique a máquina e destrave com $X ou $H.`;
  }
  const errMatch = raw.match(/error:(\d+)/i);
  if (errMatch) {
    const code = parseInt(errMatch[1], 10);
    return GRBL_ERROR_DICT[code] || `Erro GRBL #${code} na linha enviada.`;
  }
  return undefined;
}

/**
 * LaserGRBL-grade Hardware Driver for GRBL 1.1 / grblHAL / FluidNC
 * Key guarantees:
 * 1) Auto-discovery of authorized USB-Serial GRBL ports (CH340/CP210x/FTDI/ESP32/STM32) + baud negotiation
 * 2) Automatic EEPROM ($$), firmware ($I), WCO work-offset, and physical bed limit ($130/$131/$132) sync on connect
 * 3) Serialized TX write queue (no interleaving between `?` polling and G-code commands)
 * 4) True LaserGRBL Character-Counting RX buffer protocol (<= 96 bytes in flight, NO premature 4s timeout!)
 * 5) Pre-flight & runtime coordinate/speed/power hard-limit guard (zero random moves, zero motor crashes)
 * 6) Real-time active source line tracking for live 2D CAD visualization
 */
export class GrblController {
  private state: GrblMachineState = {
    connected: false,
    mode: 'disconnected',
    portLabel: 'Desconectado',
    status: 'Offline',
    mpos: { x: 0, y: 0, z: 0 },
    wpos: { x: 0, y: 0, z: 0 },
    feedOverridePct: 100,
    powerOverridePct: 100,
    laserModeEnabled: true,
    sMax: 1000,
    jobRunning: false,
    jobPaused: false,
    jobLineCurrent: 0,
    jobLineTotal: 0,
    activeLineIndex: -1,
    activeLineText: '',
    liveFeedMmMin: 0,
    liveSpindleS: 0,
    homed: false,
    alarmCode: null,
  };

  private stateListeners = new Set<StateListener>();
  private logListeners = new Set<LogListener>();
  private eepromListeners = new Set<EepromListener>();
  private hardwareSyncListeners = new Set<HardwareSyncListener>();
  private eepromMap: Record<number, number> = {};

  private serialPort: SerialPortLike | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private encoder = new TextEncoder();
  private decoder = new TextDecoder();
  private readLoopActive = false;
  private pollTimer: number | null = null;
  private pollPaused = false;

  // Serialized TX queue guarantees `?` status polls and G-code lines NEVER interleave bytes
  private txChain: Promise<void> = Promise.resolve();

  // LaserGRBL Character-Counting in-flight FIFO (never exceeds GRBL's 128-byte RX buffer)
  private inFlight: InFlightLine[] = [];
  private inFlightBytes = 0;
  private bufferWakeResolvers: Array<() => void> = [];

  // Cached GRBL 1.1 Work Coordinate Offset (WCO = MPos - WPos)
  private workCoordOffset = { x: 0, y: 0, z: 0 };
  private lastSyncInfo: GrblHardwareSyncInfo | null = null;
  private probeCaptureBuffer: string[] | null = null;
  private lastRxTimestamp = 0;
  private jobAborted = false;
  private jobAbortReason: string | null = null;
  private lastJobStopInfo: LastJobStopInfo | null = null;
  private framingAbortRequested = false;
  private framingInProgress = false;
  private virtualJobTimer: number | null = null;
  private virtualWorkOffset = { x: 0, y: 0, z: 0 };
  private virtualLimits = { x: 460, y: 460, z: 80 };
  private virtualRelativeMode = false;
  private virtualLaserActive = false;
  private virtualLaserS = 0;
  private connectionEpoch = 0;

  public getLastJobStopInfo(): LastJobStopInfo | null {
    return this.lastJobStopInfo ? { ...this.lastJobStopInfo, wposMm: { ...this.lastJobStopInfo.wposMm } } : null;
  }

  public clearLastJobStopInfo(): void {
    this.lastJobStopInfo = null;
  }

  private recordJobStopSnapshot(reason: string, severity: LastJobStopInfo['severity'], lineIdxOverride?: number, lineTextOverride?: string): void {
    const srcIdx = lineIdxOverride !== undefined && lineIdxOverride >= 0
      ? lineIdxOverride
      : this.state.activeLineIndex >= 0
        ? this.state.activeLineIndex
        : Math.max(0, this.state.jobLineCurrent);
    const lineTxt = lineTextOverride || this.state.activeLineText || '';
    this.lastJobStopInfo = {
      sourceLineIndex: srcIdx,
      execLineIndex: this.state.jobLineCurrent,
      totalExecLines: this.state.jobLineTotal,
      lineText: lineTxt,
      wposMm: { x: this.state.wpos.x, y: this.state.wpos.y },
      reason,
      severity,
      timestampIso: new Date().toISOString(),
    };
  }

  public isWebSerialSupported(): boolean {
    return typeof navigator !== 'undefined' && Boolean((navigator as NavigatorWithSerial).serial);
  }

  public getState(): GrblMachineState {
    return {
      ...this.state,
      mpos: { ...this.state.mpos },
      wpos: { ...this.state.wpos },
      hardwareLimitsMm: this.state.hardwareLimitsMm ? { ...this.state.hardwareLimitsMm } : undefined,
      hardwareProfile: this.state.hardwareProfile ? { ...this.state.hardwareProfile } : undefined,
    };
  }

  public getEeprom(): Record<number, number> {
    return { ...this.eepromMap };
  }

  public getEffectiveLimitsMm(machine?: MachineProfile): { x: number; y: number; z: number } {
    const eX = this.eepromMap[130];
    const eY = this.eepromMap[131];
    const eZ = this.eepromMap[132];
    const hwX = Number.isFinite(eX) && eX >= 20 ? eX : undefined;
    const hwY = Number.isFinite(eY) && eY >= 20 ? eY : undefined;
    const hwZ = Number.isFinite(eZ) && eZ >= 0 ? eZ : undefined;
    return {
      x: hwX ?? this.state.hardwareLimitsMm?.x ?? machine?.bedWidthMm ?? this.virtualLimits.x,
      y: hwY ?? this.state.hardwareLimitsMm?.y ?? machine?.bedHeightMm ?? this.virtualLimits.y,
      z: hwZ ?? this.state.hardwareLimitsMm?.z ?? machine?.zTravelMm ?? this.virtualLimits.z,
    };
  }

  public subscribeState(cb: StateListener): () => void {
    this.stateListeners.add(cb);
    cb(this.getState());
    return () => this.stateListeners.delete(cb);
  }

  public subscribeLog(cb: LogListener): () => void {
    this.logListeners.add(cb);
    return () => this.logListeners.delete(cb);
  }

  public subscribeEeprom(cb: EepromListener): () => void {
    this.eepromListeners.add(cb);
    cb(this.getEeprom());
    return () => this.eepromListeners.delete(cb);
  }

  public subscribeHardwareSync(cb: HardwareSyncListener): () => void {
    this.hardwareSyncListeners.add(cb);
    return () => this.hardwareSyncListeners.delete(cb);
  }

  private emitState() {
    const snap = this.getState();
    this.stateListeners.forEach((fn) => fn(snap));
  }

  private emitEeprom() {
    const snap = this.getEeprom();
    this.eepromListeners.forEach((fn) => fn(snap));
  }

  private emitHardwareSync(info: GrblHardwareSyncInfo) {
    this.hardwareSyncListeners.forEach((fn) => fn(info));
  }

  private pushLog(direction: ConsoleLogEntry['direction'], text: string, translation?: string) {
    const entry: ConsoleLogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: nowTime(),
      direction,
      text,
      translation: translation ?? translateGrblResponse(text),
    };
    this.logListeners.forEach((fn) => fn(entry));
  }

  private wakeBufferWaiters() {
    const resolvers = this.bufferWakeResolvers.splice(0, this.bufferWakeResolvers.length);
    resolvers.forEach((r) => r());
  }

  private enqueueSerialBytes(bytes: Uint8Array): Promise<void> {
    const run = async () => {
      if (!this.writer || !this.state.connected || this.state.mode !== 'web-serial') return;
      await this.writer.write(bytes);
    };
    this.txChain = this.txChain.then(run, run);
    return this.txChain;
  }

  private scoreUsbPort(port: SerialPortLike): number {
    const info = port.getInfo ? port.getInfo() : {};
    const vid = info.usbVendorId;
    if (!vid) return 0;
    const idx = KNOWN_GRBL_USB_VIDS.indexOf(vid);
    if (idx >= 0) return 100 - idx;
    return 10;
  }

  private async openAndHandshakePort(
    port: SerialPortLike,
    preferredBaud: number,
    tryFallbackBauds: boolean,
    autoHome = true
  ): Promise<{ ok: boolean; syncInfo?: GrblHardwareSyncInfo; error?: string }> {
    const candidateBauds = Array.from(
      new Set(tryFallbackBauds ? [preferredBaud || 115200, 115200, 250000, 57600] : [preferredBaud || 115200])
    );

    const info = port.getInfo ? port.getInfo() : {};
    const chipName = identifyUsbChip(info.usbVendorId, info.usbProductId);

    for (const baudRate of candidateBauds) {
      await this.disconnect();
      try {
        await port.open({ baudRate, bufferSize: 4096 });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('already open') || msg.toLowerCase().includes('locked')) {
          return {
            ok: false,
            error:
              'A porta USB já está em uso por outro programa (ex: LaserGRBL ou LightBurn). Feche o outro programa e clique em Conectar USB novamente.',
          };
        }
        return { ok: false, error: `Falha ao abrir porta USB (${baudRate} baud): ${msg}` };
      }

      this.serialPort = port;
      this.writer = port.writable ? port.writable.getWriter() : null;
      this.reader = port.readable ? port.readable.getReader() : null;
      this.eepromMap = {};
      this.workCoordOffset = { x: 0, y: 0, z: 0 };
      this.inFlight = [];
      this.inFlightBytes = 0;
      this.pollPaused = true;
      this.lastRxTimestamp = 0;

      const portLabel = `${chipName} · ${baudRate} baud`;
      this.state = {
        ...this.state,
        connected: true,
        mode: 'web-serial',
        portLabel,
        status: 'Idle',
        jobRunning: false,
        jobPaused: false,
        jobLineCurrent: 0,
        jobLineTotal: 0,
        activeLineIndex: -1,
        activeLineText: '',
        liveFeedMmMin: 0,
        liveSpindleS: 0,
        homed: false,
        hardwareProfile: undefined,
        alarmCode: null,
      };
      this.emitState();
      this.pushLog('sys', `Conectando em ${portLabel} — iniciando handshake GRBL ($I, $100, $101, $110, $130, $131)...`);

      this.probeCaptureBuffer = [];
      this.readLoopActive = true;
      void this.startReadLoop();

      // Wait for Arduino / ESP32 / MKS DTR reset boot banner (LaserGRBL standard 550ms wake)
      await sleep(550);

      // Step 1: Gentle wake + status query `?`
      await this.enqueueSerialBytes(this.encoder.encode('\r\n'));
      await sleep(160);
      await this.enqueueSerialBytes(this.encoder.encode('?'));
      await sleep(220);

      // Step 2: Query Firmware Build Info ($I)
      await this.enqueueSerialBytes(this.encoder.encode('$I\n'));
      await sleep(340);

      // Step 3: Query Full EEPROM ($$) and wait actively until $100, $101, $110, $130, $131 arrive (up to 1500ms)
      await this.enqueueSerialBytes(this.encoder.encode('$$\n'));
      for (let tick = 0; tick < 15; tick++) {
        await sleep(100);
        if (
          this.eepromMap[100] !== undefined &&
          this.eepromMap[101] !== undefined &&
          this.eepromMap[110] !== undefined &&
          this.eepromMap[130] !== undefined &&
          this.eepromMap[131] !== undefined
        ) {
          await sleep(120); // allow trailing $132 / ok to arrive
          break;
        }
      }

      // Step 4: Status poll for MPos/WPos/WCO/Alarm
      await this.enqueueSerialBytes(this.encoder.encode('?'));
      await sleep(220);

      const captured = [...(this.probeCaptureBuffer ?? [])];
      this.probeCaptureBuffer = null;

      const gotValidGrbl =
        this.lastRxTimestamp > 0 &&
        (Object.keys(this.eepromMap).length > 0 ||
          captured.some((l) => /grbl|ok|\[ver:|alarm:|^\$\d+=/i.test(l)) ||
          this.state.status !== 'Offline');

      if (!gotValidGrbl && tryFallbackBauds && baudRate !== candidateBauds[candidateBauds.length - 1]) {
        this.pushLog('sys', `Sem resposta GRBL em ${baudRate} baud — testando próxima taxa automaticamente...`);
        continue;
      }

      // Parse detected hardware & EEPROM limits ($I, $100, $101, $110, $111, $130, $131, $132)
      const detected = parseGrblProbeResponses({
        rawLines: captured,
        usbVendorId: info.usbVendorId,
        usbProductId: info.usbProductId,
        portLabel,
      });

      const stepsPerMmX = Number.isFinite(this.eepromMap[100]) && this.eepromMap[100] > 0 ? this.eepromMap[100] : undefined;
      const stepsPerMmY = Number.isFinite(this.eepromMap[101]) && this.eepromMap[101] > 0 ? this.eepromMap[101] : undefined;
      const maxRateX = Number.isFinite(this.eepromMap[110]) && this.eepromMap[110] > 0 ? this.eepromMap[110] : undefined;
      const maxRateY = Number.isFinite(this.eepromMap[111]) && this.eepromMap[111] > 0 ? this.eepromMap[111] : undefined;
      const bedWidthMm =
        Number.isFinite(this.eepromMap[130]) && this.eepromMap[130] >= 20
          ? this.eepromMap[130]
          : detected.bedWidthMm;
      const bedHeightMm =
        Number.isFinite(this.eepromMap[131]) && this.eepromMap[131] >= 20
          ? this.eepromMap[131]
          : detected.bedHeightMm;
      const zTravelMm =
        Number.isFinite(this.eepromMap[132]) && this.eepromMap[132] >= 0
          ? this.eepromMap[132]
          : detected.zTravelMm;
      const sMax = Number.isFinite(this.eepromMap[30]) && this.eepromMap[30] > 0 ? this.eepromMap[30] : detected.sMax;
      const laserModeEnabled =
        this.eepromMap[32] !== undefined ? this.eepromMap[32] >= 1 : detected.laserModeEnabled;
      const homingEnabled = this.eepromMap[22] !== undefined ? this.eepromMap[22] >= 1 : undefined;

      if (bedWidthMm && bedHeightMm) {
        this.state.hardwareLimitsMm = {
          x: bedWidthMm,
          y: bedHeightMm,
          z: zTravelMm ?? 0,
        };
      }
      this.state.hardwareProfile = {
        firmwareName: detected.firmwareName,
        stepsPerMmX,
        stepsPerMmY,
        maxRateX,
        maxRateY,
      };
      if (sMax) this.state.sMax = sMax;
      if (laserModeEnabled !== undefined) this.state.laserModeEnabled = laserModeEnabled;

      this.emitState();
      this.emitEeprom();

      const handshakeParts = [
        `$I=${detected.firmwareName || 'GRBL'}`,
        stepsPerMmX !== undefined ? `$100=${stepsPerMmX}` : null,
        stepsPerMmY !== undefined ? `$101=${stepsPerMmY}` : null,
        maxRateX !== undefined ? `$110=${maxRateX}` : null,
        bedWidthMm !== undefined ? `$130=${bedWidthMm}` : null,
        bedHeightMm !== undefined ? `$131=${bedHeightMm}` : null,
      ].filter(Boolean);
      this.pushLog('sys', `Handshake GRBL concluído (${chipName}): ${handshakeParts.join(' · ')}`);

      // Start clean 250ms queued `?` polling (LaserGRBL standard cadence)
      this.pollPaused = false;
      this.pollTimer = window.setInterval(() => {
        if (this.state.connected && this.state.mode === 'web-serial' && !this.pollPaused) {
          void this.sendRealtimeByte('?');
        }
      }, 250);

      // Step 5: Automatic Auto-Home ($H) & Origin (0,0) alignment right on USB connect!
      let autoHomed = false;
      let autoHomeNote: string | undefined;

      if (autoHome) {
        if (homingEnabled === false) {
          // Machine firmware explicitly reports $22=0 (no physical limit switches): zero current position as (0,0)
          if (this.state.status === 'Alarm') {
            await this.sendCommand('$X', { silentLog: true });
          }
          await this.sendCommand('G92 X0 Y0 Z0');
          await this.sendRealtimeByte('?');
          this.state.homed = true;
          this.state.alarmCode = null;
          autoHomed = true;
          autoHomeNote = 'Sem fim de curso ($22=0): posição atual definida como origem (0,0) da chapa virtual.';
          this.pushLog('sys', autoHomeNote);
        } else {
          this.pushLog('sys', 'Executando Auto-Home ($H) para alinhar a origem (0,0) da máquina...');
          const homedOk = await this.sendCommand('$H');
          if (homedOk) {
            await this.alignWorkOriginToHomeZero();
            this.state.homed = true;
            this.state.alarmCode = null;
            this.state.status = 'Idle';
            autoHomed = true;
            autoHomeNote = 'Auto-Home ($H) concluído — origem (0,0) e chapa virtual alinhadas.';
            this.pushLog('sys', autoHomeNote);
          } else {
            // Graceful fallback if controller rejected $H (e.g. error:5 homing disabled)
            if (this.state.status === 'Alarm') {
              await this.sendCommand('$X', { silentLog: true });
            }
            await this.sendCommand('G92 X0 Y0 Z0', { silentLog: true });
            await this.sendRealtimeByte('?');
            this.state.homed = true;
            autoHomed = true;
            autoHomeNote = 'Auto-Home físico indisponível — origem (0,0) sincronizada na posição atual (G92).';
            this.pushLog('sys', autoHomeNote);
          }
        }
      }

      const syncInfo: GrblHardwareSyncInfo = {
        portLabel,
        chipName,
        baudRate,
        firmwareName: detected.firmwareName,
        detectedModelName: detected.detectedModelName,
        matchedPresetId: detected.matchedPresetId,
        stepsPerMmX,
        stepsPerMmY,
        bedWidthMm,
        bedHeightMm,
        zTravelMm,
        sMax,
        laserModeEnabled,
        maxRateX,
        maxRateY,
        accelX: this.eepromMap[120],
        softLimitsEnabled: this.eepromMap[20] !== undefined ? this.eepromMap[20] >= 1 : undefined,
        hardLimitsEnabled: this.eepromMap[21] !== undefined ? this.eepromMap[21] >= 1 : undefined,
        homingEnabled,
        homingDirMask: this.eepromMap[23],
        autoHomed,
        autoHomeNote,
        eeprom: this.getEeprom(),
        detected,
      };

      this.lastSyncInfo = syncInfo;
      this.emitState();
      this.emitHardwareSync(syncInfo);
      return { ok: true, syncInfo };
    }

    await this.disconnect();
    return {
      ok: false,
      error:
        'A porta USB abriu, mas não respondeu ao protocolo GRBL (115200/250000/57600 baud). Verifique se a máquina está ligada na energia e o cabo USB transmite dados.',
    };
  }

  /**
   * LaserGRBL-style Auto-Detect & Connect:
   * 1) Scans previously authorized USB ports (prioritizing CH340, CP210x, FTDI, ESP32, STM32, Arduino)
   * 2) Automatically connects, executes GRBL handshake ($I, $100, $101, $110, $130, $131), and performs Auto-Home ($H)
   * 3) If no authorized port is plugged in (first connection in browser), opens the filtered USB picker once
   */
  public async connectWebSerialAuto(
    machine: MachineProfile,
    options?: { forcePicker?: boolean; autoHome?: boolean; silentOnly?: boolean }
  ): Promise<{ ok: boolean; syncInfo?: GrblHardwareSyncInfo; error?: string }> {
    const nav = navigator as NavigatorWithSerial;
    if (!nav.serial) {
      return {
        ok: false,
        error:
          'Web Serial API indisponível neste navegador. Use Google Chrome ou Microsoft Edge em aba própria HTTPS, ou use a Controladora GRBL Virtual.',
      };
    }

    const autoHome = options?.autoHome ?? true;

    try {
      // Step 1: Try previously granted USB ports automatically (plug-and-play!)
      if (!options?.forcePicker && nav.serial.getPorts) {
        const existingPorts = await nav.serial.getPorts();
        if (existingPorts.length > 0) {
          const sorted = [...existingPorts].sort((a, b) => this.scoreUsbPort(b) - this.scoreUsbPort(a));
          this.pushLog(
            'sys',
            `Autodetecção serial: ${sorted.length} porta(s) USB autorizada(s) encontrada(s) — conectando...`
          );
          for (const candidate of sorted) {
            const attempt = await this.openAndHandshakePort(candidate, machine.baudRate, true, autoHome);
            if (attempt.ok) {
              return attempt;
            }
          }
          this.pushLog('sys', 'Nenhuma porta previamente autorizada respondeu — selecione a porta USB da gravadora.');
        }
      }

      if (options?.silentOnly) {
        const msg =
          'Nenhuma porta USB padrão previamente autorizada respondeu neste PC. Clique em "Conectar USB" 1 vez no computador da máquina para autorizar a porta padrão (ou use GRBL Virtual).';
        this.pushLog('err', msg);
        return { ok: false, error: msg };
      }

      // Step 2: First-time browser permission (filtered to known GRBL USB chips, fallback to all serial ports)
      let pickedPort: SerialPortLike;
      try {
        pickedPort = await nav.serial.requestPort({ filters: KNOWN_GRBL_USB_FILTERS });
      } catch (filterErr) {
        const msg = filterErr instanceof Error ? filterErr.message : String(filterErr);
        // If user cancelled, stop cleanly; only fallback if browser rejected filter syntax
        if (msg.includes('No port selected')) {
          throw filterErr;
        }
        pickedPort = await nav.serial.requestPort();
      }

      return await this.openAndHandshakePort(pickedPort, machine.baudRate, true, autoHome);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const friendly =
        msg.includes('policy') || msg.includes('disallowed')
          ? 'O navegador bloqueou a porta USB dentro deste iframe de pré-visualização. Abra o app em uma aba própria (URL publicada) para conectar via USB, ou use o Modo Simulador GRBL Virtual.'
          : msg.includes('No port selected')
            ? 'Nenhuma porta serial selecionada. Conecte o cabo USB da máquina e tente novamente.'
            : `Erro ao conectar na porta USB: ${msg}`;
      this.pushLog('err', friendly);
      return { ok: false, error: friendly };
    }
  }

  public async connectWebSerial(machine: MachineProfile): Promise<{ ok: boolean; error?: string }> {
    const res = await this.connectWebSerialAuto(machine);
    return { ok: res.ok, error: res.error };
  }

  public async detectConnectedMachine(options?: {
    baudRate?: number;
    silentExistingOnly?: boolean;
  }): Promise<DetectedHardwareInfo> {
    const baudRate = options?.baudRate ?? 115200;
    const nav = navigator as NavigatorWithSerial;

    if (!nav.serial) {
      return {
        status: 'unavailable',
        detectedAt: new Date().toISOString(),
        portLabel: 'Web Serial Indisponível',
        equipmentType: 'diode',
        needsWattageConfirmation: true,
        summary:
          'A detecção automática USB requer Chrome ou Edge em aba própria HTTPS. Informe abaixo sua máquina e a potência do laser.',
        rawLines: [],
      };
    }

    try {
      // Reuse active Web Serial port if already connected
      if (this.state.connected && this.state.mode === 'web-serial' && this.serialPort) {
        const info = this.serialPort.getInfo ? this.serialPort.getInfo() : {};
        this.pollPaused = true;
        this.probeCaptureBuffer = [];
        await this.enqueueSerialBytes(this.encoder.encode('$I\n'));
        await sleep(320);
        await this.enqueueSerialBytes(this.encoder.encode('$$\n'));
        await sleep(950);
        const captured = [...this.probeCaptureBuffer];
        this.probeCaptureBuffer = null;
        this.pollPaused = false;
        return parseGrblProbeResponses({
          rawLines: captured,
          usbVendorId: info.usbVendorId,
          usbProductId: info.usbProductId,
          portLabel: this.state.portLabel,
        });
      }

      if (options?.silentExistingOnly && nav.serial.getPorts) {
        const existingPorts = await nav.serial.getPorts();
        if (existingPorts.length === 0) {
          return {
            status: 'not-found',
            detectedAt: new Date().toISOString(),
            portLabel: 'Nenhuma máquina autorizada ainda',
            equipmentType: 'diode',
            needsWattageConfirmation: true,
            summary: 'Clique em "Conectar USB (Auto)" para detectar automaticamente sua máquina Laser ou CNC.',
            rawLines: [],
          };
        }
      }

      const dummyProfile = { baudRate } as MachineProfile;
      const res = await this.connectWebSerialAuto(dummyProfile);
      if (res.ok && res.syncInfo) {
        return res.syncInfo.detected;
      }

      return {
        status: res.error?.includes('iframe') ? 'unavailable' : 'not-found',
        detectedAt: new Date().toISOString(),
        portLabel: 'USB não conectado',
        equipmentType: 'diode',
        needsWattageConfirmation: true,
        summary:
          res.error ||
          'Não foi possível identificar automaticamente. Verifique o cabo USB ou selecione o modelo manualmente.',
        rawLines: [],
      };
    } catch (err) {
      this.probeCaptureBuffer = null;
      this.pollPaused = false;
      const msg = err instanceof Error ? err.message : String(err);
      return {
        status: 'error',
        detectedAt: new Date().toISOString(),
        portLabel: 'Erro USB',
        equipmentType: 'diode',
        needsWattageConfirmation: true,
        summary: `Não foi possível identificar automaticamente (${msg}).`,
        rawLines: [],
      };
    }
  }

  public connectVirtual(machine: MachineProfile) {
    this.connectionEpoch++;
    this.jobAborted = true;
    this.readLoopActive = false;
    this.pollPaused = true;
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.virtualJobTimer !== null) {
      clearTimeout(this.virtualJobTimer);
      this.virtualJobTimer = null;
    }
    // Detach any old Web Serial handles asynchronously without mutating the new virtual state
    const oldReader = this.reader;
    const oldWriter = this.writer;
    const oldPort = this.serialPort;
    this.reader = null;
    this.writer = null;
    this.serialPort = null;
    if (oldReader || oldWriter || oldPort) {
      void (async () => {
        try {
          await oldReader?.cancel();
          oldReader?.releaseLock();
        } catch {
          // ignore
        }
        try {
          oldWriter?.releaseLock();
        } catch {
          // ignore
        }
        try {
          await oldPort?.close();
        } catch {
          // ignore
        }
      })();
    }
    for (const item of this.inFlight) {
      item.resolveAck?.(false);
    }
    this.inFlight = [];
    this.inFlightBytes = 0;
    this.wakeBufferWaiters();

    this.virtualWorkOffset = { x: 0, y: 0, z: 0 };
    this.virtualRelativeMode = false;
    this.virtualLaserActive = false;
    this.virtualLaserS = 0;
    this.virtualLimits = {
      x: machine.bedWidthMm,
      y: machine.bedHeightMm,
      z: machine.zTravelMm,
    };
    this.eepromMap = buildDefaultVirtualEeprom(machine);
    this.state = {
      connected: true,
      mode: 'virtual',
      portLabel: `GRBL Virtual · ${machine.name}`,
      status: 'Idle',
      mpos: { x: 0, y: 0, z: 0 },
      wpos: { x: 0, y: 0, z: 0 },
      feedOverridePct: 100,
      powerOverridePct: 100,
      laserModeEnabled: machine.laserMode,
      sMax: machine.sMax,
      jobRunning: false,
      jobPaused: false,
      jobLineCurrent: 0,
      jobLineTotal: 0,
      activeLineIndex: -1,
      activeLineText: '',
      liveFeedMmMin: 0,
      liveSpindleS: 0,
      homed: true,
      hardwareLimitsMm: { x: machine.bedWidthMm, y: machine.bedHeightMm, z: machine.zTravelMm },
      hardwareProfile: {
        firmwareName: 'GRBL 1.1h Virtual',
        stepsPerMmX: this.eepromMap[100],
        stepsPerMmY: this.eepromMap[101],
        maxRateX: this.eepromMap[110],
        maxRateY: this.eepromMap[111],
      },
      alarmCode: null,
    };
    this.emitState();
    this.emitEeprom();
    this.pushLog(
      'sys',
      `Controladora GRBL 1.1h Virtual iniciada (${machine.bedWidthMm}×${machine.bedHeightMm}×${machine.zTravelMm} mm · Home X0 Y0)`
    );
    this.pushLog('rx', `Grbl 1.1h [${machine.name} Virtual] '$' for help`);
    this.pushLog(
      'rx',
      `$130=${machine.bedWidthMm} | $131=${machine.bedHeightMm} | $30=${machine.sMax} | $32=${machine.laserMode ? 1 : 0}`
    );
  }

  public async disconnect() {
    const epoch = ++this.connectionEpoch;
    if (this.state.jobRunning && !this.lastJobStopInfo) {
      this.recordJobStopSnapshot('Conexão USB/serial desconectada durante o corte.', 'disconnected');
    }
    this.jobAborted = true;
    this.readLoopActive = false;
    this.pollPaused = true;
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.virtualJobTimer !== null) {
      clearTimeout(this.virtualJobTimer);
      this.virtualJobTimer = null;
    }
    try {
      await this.reader?.cancel();
      this.reader?.releaseLock();
    } catch {
      // ignore close errors
    }
    try {
      this.writer?.releaseLock();
    } catch {
      // ignore
    }
    try {
      await this.serialPort?.close();
    } catch {
      // ignore
    }
    this.reader = null;
    this.writer = null;
    this.serialPort = null;

    // Release all in-flight waiters cleanly so no promises hang
    for (const item of this.inFlight) {
      item.resolveAck?.(false);
    }
    this.inFlight = [];
    this.inFlightBytes = 0;
    this.wakeBufferWaiters();

    // If a newer connection started while awaiting close, do not clobber it
    if (epoch !== this.connectionEpoch) return;

    this.virtualRelativeMode = false;
    this.virtualLaserActive = false;
    this.virtualLaserS = 0;
    this.state = {
      ...this.state,
      connected: false,
      mode: 'disconnected',
      portLabel: 'Desconectado',
      status: 'Offline',
      jobRunning: false,
      jobPaused: false,
      activeLineIndex: -1,
      activeLineText: '',
      liveFeedMmMin: 0,
      liveSpindleS: 0,
      homed: false,
      hardwareLimitsMm: undefined,
      hardwareProfile: undefined,
    };
    this.emitState();
  }

  private async startReadLoop() {
    if (!this.reader) return;
    let buffer = '';
    try {
      while (this.readLoopActive) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value) {
          this.lastRxTimestamp = Date.now();
          buffer += this.decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? '';
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;
            this.handleIncomingSerialLine(line);
          }
        }
      }
    } catch (err) {
      if (this.readLoopActive) {
        this.pushLog(
          'err',
          `Conexão serial interrompida: ${err instanceof Error ? err.message : String(err)}`
        );
        void this.disconnect();
      }
    }
  }

  private handleIncomingSerialLine(line: string) {
    if (this.probeCaptureBuffer && !line.startsWith('<')) {
      this.probeCaptureBuffer.push(line);
    }

    // 1. GRBL real-time status report: <Idle|MPos:...|WCO:...|FS:...|Bf:...>
    if (line.startsWith('<') && line.endsWith('>')) {
      this.parseGrblStatusReport(line);
      return;
    }

    // 2. Command ACK: `ok`
    if (line === 'ok') {
      const doneItem = this.inFlight.shift();
      if (doneItem) {
        this.inFlightBytes = Math.max(0, this.inFlightBytes - doneItem.bytes);
        if (this.state.jobRunning && doneItem.executableIndex >= 0) {
          this.state.jobLineCurrent = Math.max(this.state.jobLineCurrent, doneItem.executableIndex + 1);
          const nextInFlight = this.inFlight[0];
          if (nextInFlight && nextInFlight.sourceLineIdx >= 0) {
            this.state.activeLineIndex = nextInFlight.sourceLineIdx;
            this.state.activeLineText = nextInFlight.cmd;
          }
          this.emitState();
        }
        doneItem.resolveAck?.(true);
      }
      this.wakeBufferWaiters();
      return;
    }

    // 3. Command Error: `error:XX` — MUST also pop inFlight FIFO so character-counting NEVER desynchronizes!
    const errMatch = line.match(/^error:(\d+)/i);
    if (errMatch) {
      const errCode = parseInt(errMatch[1], 10);
      const doneItem = this.inFlight.shift();
      if (doneItem) {
        this.inFlightBytes = Math.max(0, this.inFlightBytes - doneItem.bytes);
        doneItem.resolveAck?.(false, errCode);
      }
      const isBenignCoolant = errCode === 20 && doneItem?.allowUnsupportedError;
      if (isBenignCoolant) {
        this.pushLog(
          'sys',
          `Aviso: placa não suporta comando "${doneItem?.cmd}" (error:20) — ignorado com segurança.`
        );
      } else {
        this.pushLog(
          'err',
          doneItem ? `${line} (linha "${doneItem.cmd}")` : line,
          translateGrblResponse(line)
        );
        // Critical protection: abort active job immediately on any motion/G-code error so laser NEVER cuts randomly!
        if (this.state.jobRunning) {
          const errDetail = translateGrblResponse(line);
          const msg = `Erro GRBL #${errCode} na linha "${doneItem?.cmd ?? '?'}"${errDetail ? ` (${errDetail})` : ''} — corte interrompido por segurança.`;
          this.recordJobStopSnapshot(msg, 'error', doneItem?.sourceLineIdx, doneItem?.cmd);
          this.abortActiveJobWithSafety(msg, 'error');
        }
      }
      this.wakeBufferWaiters();
      return;
    }

    // 4. EEPROM setting line: `$130=400.000`
    const eepromMatch = line.match(/^\$(\d+)=(-?\d+(?:\.\d+)?)/);
    if (eepromMatch) {
      const code = parseInt(eepromMatch[1], 10);
      const val = parseFloat(eepromMatch[2]);
      if (Number.isFinite(code) && Number.isFinite(val)) {
        this.eepromMap[code] = val;
        this.emitEeprom();
        if (code === 32) {
          this.state.laserModeEnabled = val >= 1;
          this.emitState();
        } else if (code === 30 && val > 0) {
          this.state.sMax = val;
          this.emitState();
        } else if (code === 130 || code === 131 || code === 132) {
          const cur = this.state.hardwareLimitsMm ?? { x: 460, y: 460, z: 0 };
          this.state.hardwareLimitsMm = {
            x: code === 130 && val >= 20 ? val : cur.x,
            y: code === 131 && val >= 20 ? val : cur.y,
            z: code === 132 && val >= 0 ? val : cur.z,
          };
          this.emitState();
        }
      }
    }

    // 5. Critical ALARM (Hard Limit, Soft Limit, Homing Fail, etc.)
    const alarmMatch = line.match(/ALARM:(\d+)/i);
    if (alarmMatch) {
      const alarmCode = parseInt(alarmMatch[1], 10);
      this.state.status = 'Alarm';
      this.state.alarmCode = alarmCode;
      this.pushLog('err', line, translateGrblResponse(line));
      if (this.state.jobRunning) {
        const alarmDetail = translateGrblResponse(line);
        const msg = `ALARME GRBL #${alarmCode}${alarmDetail ? ` (${alarmDetail})` : ''} — laser desligado imediatamente (M5).`;
        this.recordJobStopSnapshot(msg, 'alarm');
        this.abortActiveJobWithSafety(msg, 'alarm');
      } else {
        this.emitState();
      }
      return;
    }

    this.pushLog('rx', line);
  }

  private abortActiveJobWithSafety(reason: string, severity: LastJobStopInfo['severity'] = 'error') {
    if (!this.lastJobStopInfo) {
      this.recordJobStopSnapshot(reason, severity);
    }
    this.jobAborted = true;
    this.jobAbortReason = reason;
    this.state.jobRunning = false;
    this.state.jobPaused = false;
    this.state.activeLineIndex = -1;
    this.state.activeLineText = '';
    this.state.liveSpindleS = 0;

    for (const item of this.inFlight) {
      item.resolveAck?.(false);
    }
    this.inFlight = [];
    this.inFlightBytes = 0;
    this.wakeBufferWaiters();

    this.emitState();
    this.pushLog('err', reason);
    if (this.state.mode === 'web-serial') {
      // Feed hold + laser off immediately
      void this.enqueueSerialBytes(new Uint8Array([0x21])); // '!'
      void this.enqueueSerialBytes(this.encoder.encode('M5\n'));
    }
  }

  private parseGrblStatusReport(report: string) {
    // Example: <Run|MPos:12.345,45.678,0.000|FS:1200,800|WCO:0.000,0.000,0.000|Bf:15,128>
    const inner = report.slice(1, -1);
    const parts = inner.split('|');
    const rawStatus = parts[0].split(':')[0] as GrblMachineState['status'];
    const prevStatus = this.state.status;

    if (['Idle', 'Run', 'Hold', 'Home', 'Alarm', 'Check'].includes(rawStatus)) {
      this.state.status = rawStatus;
      if (rawStatus !== 'Alarm' && this.state.alarmCode !== null) {
        this.state.alarmCode = null;
      }
      if (prevStatus === 'Home' && rawStatus === 'Idle') {
        this.state.homed = true;
      }
    }

    let reportedMPos: { x: number; y: number; z: number } | null = null;
    let reportedWPos: { x: number; y: number; z: number } | null = null;

    for (const part of parts.slice(1)) {
      if (part.startsWith('WCO:')) {
        const [wx, wy, wz] = part.slice(4).split(',').map(Number);
        if (Number.isFinite(wx) && Number.isFinite(wy)) {
          this.workCoordOffset = { x: wx, y: wy, z: Number.isFinite(wz) ? wz : 0 };
        }
      } else if (part.startsWith('MPos:')) {
        const [x, y, z] = part.slice(5).split(',').map(Number);
        if (Number.isFinite(x) && Number.isFinite(y)) {
          reportedMPos = { x, y, z: Number.isFinite(z) ? z : 0 };
        }
      } else if (part.startsWith('WPos:')) {
        const [x, y, z] = part.slice(5).split(',').map(Number);
        if (Number.isFinite(x) && Number.isFinite(y)) {
          reportedWPos = { x, y, z: Number.isFinite(z) ? z : 0 };
        }
      } else if (part.startsWith('FS:')) {
        const [f, s] = part.slice(3).split(',').map(Number);
        if (Number.isFinite(f)) this.state.liveFeedMmMin = Math.round(f);
        if (Number.isFinite(s)) this.state.liveSpindleS = Math.round(s);
      } else if (part.startsWith('F:')) {
        const f = Number(part.slice(2));
        if (Number.isFinite(f)) this.state.liveFeedMmMin = Math.round(f);
      } else if (part.startsWith('Ov:')) {
        const [ovF, , ovS] = part.slice(3).split(',').map(Number);
        if (Number.isFinite(ovF)) this.state.feedOverridePct = ovF;
        if (Number.isFinite(ovS)) this.state.powerOverridePct = ovS;
      }
    }

    if (reportedMPos) {
      this.state.mpos = {
        x: Number(reportedMPos.x.toFixed(2)),
        y: Number(reportedMPos.y.toFixed(2)),
        z: Number(reportedMPos.z.toFixed(2)),
      };
      this.state.wpos = {
        x: Number((reportedMPos.x - this.workCoordOffset.x).toFixed(2)),
        y: Number((reportedMPos.y - this.workCoordOffset.y).toFixed(2)),
        z: Number((reportedMPos.z - this.workCoordOffset.z).toFixed(2)),
      };
    } else if (reportedWPos) {
      this.state.wpos = {
        x: Number(reportedWPos.x.toFixed(2)),
        y: Number(reportedWPos.y.toFixed(2)),
        z: Number(reportedWPos.z.toFixed(2)),
      };
      this.state.mpos = {
        x: Number((reportedWPos.x + this.workCoordOffset.x).toFixed(2)),
        y: Number((reportedWPos.y + this.workCoordOffset.y).toFixed(2)),
        z: Number((reportedWPos.z + this.workCoordOffset.z).toFixed(2)),
      };
    }

    this.emitState();
  }

  private async sendRealtimeByte(charOrCode: string | number) {
    if (!this.state.connected) return;
    if (this.state.mode === 'web-serial' && this.writer) {
      const byte =
        typeof charOrCode === 'number' ? new Uint8Array([charOrCode]) : this.encoder.encode(charOrCode);
      await this.enqueueSerialBytes(byte);
    }
  }

  /**
   * Sends a single synchronous command and waits for real `ok` or `error:XX` from GRBL.
   * For long operations like `$H` (Homing), waits up to 60s without prematurely timing out!
   */
  public async sendCommand(cmd: string, options?: { silentLog?: boolean }): Promise<boolean> {
    const clean = cmd.split(';')[0].trim();
    if (!clean || !this.state.connected) return false;

    if (!options?.silentLog) {
      this.pushLog('tx', clean);
    }

    if (this.state.mode === 'web-serial' && this.writer) {
      const payload = `${clean}\n`;
      const payloadBytes = this.encoder.encode(payload);
      const upper = clean.toUpperCase();
      const allowUnsupportedError = upper === 'M8' || upper === 'M9';

      // Wait until RX buffer has room
      while (
        this.state.connected &&
        (this.inFlightBytes + payloadBytes.length > GRBL_SAFE_RX_BYTES || this.inFlight.length >= GRBL_MAX_INFLIGHT_LINES)
      ) {
        await new Promise<void>((r) => this.bufferWakeResolvers.push(r));
      }
      if (!this.state.connected) return false;

      let settled = false;
      const ackPromise = new Promise<boolean>((resolve) => {
        const entry: InFlightLine = {
          bytes: payloadBytes.length,
          cmd: clean,
          sourceLineIdx: -1,
          executableIndex: -1,
          allowUnsupportedError,
          resolveAck: (ok) => {
            if (!settled) {
              settled = true;
              resolve(ok);
            }
          },
        };
        this.inFlight.push(entry);
        this.inFlightBytes += payloadBytes.length;

        // Only apply a generous safety timeout for non-motion system commands (never 4s for homing/motion)
        const isHoming = upper === '$H';
        const isMotion = /^(G0|G1|G2|G3|\$J=)/i.test(upper);
        const timeoutMs = isHoming ? 90_000 : isMotion ? 120_000 : 12_000;
        window.setTimeout(() => {
          if (!settled) {
            settled = true;
            const idx = this.inFlight.indexOf(entry);
            if (idx >= 0) {
              this.inFlight.splice(idx, 1);
              this.inFlightBytes = Math.max(0, this.inFlightBytes - entry.bytes);
            }
            this.wakeBufferWaiters();
            resolve(false);
          }
        }, timeoutMs);
      });

      await this.enqueueSerialBytes(payloadBytes);
      return await ackPromise;
    }

    // Virtual GRBL execution
    this.executeVirtualCommand(clean);
    return true;
  }

  private executeVirtualCommand(raw: string) {
    const cmd = raw.split(';')[0].trim().toUpperCase();
    if (!cmd) return;

    const maxX = this.virtualLimits.x;
    const maxY = this.virtualLimits.y;
    const maxZ = Math.max(80, this.virtualLimits.z);

    if (cmd === '$H') {
      this.virtualWorkOffset = { x: 0, y: 0, z: 0 };
      this.state.mpos = { x: 0, y: 0, z: 0 };
      this.state.wpos = { x: 0, y: 0, z: 0 };
      this.state.homed = true;
      this.state.alarmCode = null;
      this.state.status = 'Idle';
      this.pushLog('rx', 'ok (Homing concluído — Máquina e Chapa alinhadas em X0.00 Y0.00)');
    } else if (cmd === '$X') {
      this.state.alarmCode = null;
      this.state.status = 'Idle';
      this.pushLog('rx', '[MSG:Caution: Unlocked] ok');
    } else if (/^\$(\d+)=(-?\d+(?:\.\d+)?)$/.test(cmd)) {
      const m = cmd.match(/^\$(\d+)=(-?\d+(?:\.\d+)?)$/)!;
      const code = parseInt(m[1], 10);
      const val = parseFloat(m[2]);
      this.eepromMap[code] = val;
      if (code === 32) this.state.laserModeEnabled = val >= 1;
      if (code === 30 && val > 0) this.state.sMax = val;
      if (code === 130 && val >= 20) this.virtualLimits.x = val;
      if (code === 131 && val >= 20) this.virtualLimits.y = val;
      if (code === 132 && val >= 0) this.virtualLimits.z = val;
      this.state.hardwareLimitsMm = { ...this.virtualLimits };
      this.emitEeprom();
      this.pushLog('rx', `ok ($${code}=${val} salvo na EEPROM virtual)`);
    } else if (cmd === '$$') {
      const sortedCodes = Object.keys(this.eepromMap)
        .map(Number)
        .sort((a, b) => a - b);
      if (sortedCodes.length === 0) {
        this.pushLog('rx', `$30=${this.state.sMax} | $31=0 | $32=${this.state.laserModeEnabled ? 1 : 0}`);
      } else {
        for (const c of sortedCodes) {
          this.pushLog('rx', `$${c}=${this.eepromMap[c]}`);
        }
      }
      this.emitEeprom();
    } else if (cmd === 'G92.1') {
      this.virtualWorkOffset = { x: 0, y: 0, z: 0 };
      this.state.wpos = { ...this.state.mpos };
      this.pushLog('rx', 'ok (Offset G92 limpo)');
    } else if (cmd.startsWith('G92')) {
      this.virtualWorkOffset = { ...this.state.mpos };
      this.state.wpos = { x: 0, y: 0, z: 0 };
      this.pushLog('rx', 'ok (Origem de trabalho definida em 0,0,0)');
    } else if (cmd.startsWith('$J=')) {
      const isRel = cmd.includes('G91');
      const xm = cmd.match(/X(-?\d+(?:\.\d+)?)/);
      const ym = cmd.match(/Y(-?\d+(?:\.\d+)?)/);
      const zm = cmd.match(/Z(-?\d+(?:\.\d+)?)/);
      const dx = xm ? parseFloat(xm[1]) : 0;
      const dy = ym ? parseFloat(ym[1]) : 0;
      const dz = zm ? parseFloat(zm[1]) : 0;
      if (isRel) {
        this.state.mpos.x = Number(Math.max(0, Math.min(maxX, this.state.mpos.x + dx)).toFixed(2));
        this.state.mpos.y = Number(Math.max(0, Math.min(maxY, this.state.mpos.y + dy)).toFixed(2));
        this.state.mpos.z = Number(Math.max(-maxZ, Math.min(maxZ, this.state.mpos.z + dz)).toFixed(2));
      }
      this.state.wpos = {
        x: Number((this.state.mpos.x - this.virtualWorkOffset.x).toFixed(2)),
        y: Number((this.state.mpos.y - this.virtualWorkOffset.y).toFixed(2)),
        z: Number((this.state.mpos.z - this.virtualWorkOffset.z).toFixed(2)),
      };
      this.pushLog('rx', 'ok');
    } else if (cmd === 'G90') {
      this.virtualRelativeMode = false;
      this.pushLog('rx', 'ok');
    } else if (cmd === 'G91') {
      this.virtualRelativeMode = true;
      this.pushLog('rx', 'ok');
    } else if (cmd.startsWith('G0') || cmd.startsWith('G1')) {
      const isRapid = cmd.startsWith('G0');
      const isRel = this.virtualRelativeMode || /\bG91\b/.test(cmd);
      const isAbs = /\bG90\b/.test(cmd);
      if (isAbs) this.virtualRelativeMode = false;
      const xm = cmd.match(/X(-?\d+(?:\.\d+)?)/);
      const ym = cmd.match(/Y(-?\d+(?:\.\d+)?)/);
      const zm = cmd.match(/Z(-?\d+(?:\.\d+)?)/);
      const fm = cmd.match(/F(\d+(?:\.\d+)?)/);
      const sm = cmd.match(/S(\d+(?:\.\d+)?)/);
      if (xm) {
        const v = parseFloat(xm[1]);
        this.state.wpos.x = Number((isRel && !isAbs ? this.state.wpos.x + v : v).toFixed(2));
      }
      if (ym) {
        const v = parseFloat(ym[1]);
        this.state.wpos.y = Number((isRel && !isAbs ? this.state.wpos.y + v : v).toFixed(2));
      }
      if (zm) {
        const v = parseFloat(zm[1]);
        this.state.wpos.z = Number((isRel && !isAbs ? this.state.wpos.z + v : v).toFixed(2));
      }
      if (fm) this.state.liveFeedMmMin = Math.round(parseFloat(fm[1]));
      if (sm) {
        this.virtualLaserS = Math.round(parseFloat(sm[1]));
      }
      if (isRapid) {
        this.state.liveSpindleS = 0;
      } else {
        if (/\bM3\b|\bM4\b/.test(cmd)) {
          this.virtualLaserActive = true;
        }
        this.state.liveSpindleS = this.virtualLaserActive || sm ? this.virtualLaserS : 0;
      }
      this.state.mpos = {
        x: Number((this.state.wpos.x + this.virtualWorkOffset.x).toFixed(2)),
        y: Number((this.state.wpos.y + this.virtualWorkOffset.y).toFixed(2)),
        z: Number((this.state.wpos.z + this.virtualWorkOffset.z).toFixed(2)),
      };
      this.pushLog('rx', 'ok');
    } else if (cmd.startsWith('M5') || cmd.startsWith('M107')) {
      this.virtualLaserActive = false;
      this.virtualLaserS = 0;
      this.state.liveSpindleS = 0;
      this.pushLog('rx', 'ok');
    } else if (cmd.startsWith('M3') || cmd.startsWith('M4')) {
      const sm = cmd.match(/S(\d+(?:\.\d+)?)/);
      this.virtualLaserActive = true;
      if (sm) {
        this.virtualLaserS = Math.round(parseFloat(sm[1]));
      }
      this.state.liveSpindleS = this.virtualLaserS;
      this.pushLog('rx', 'ok');
    } else {
      this.pushLog('rx', 'ok');
    }
    this.emitState();
  }

  public async jog(axis: 'X' | 'Y' | 'Z', deltaMm: number, feedMmMin = 1500) {
    if (!this.state.connected || this.state.jobRunning) return;
    const limits = this.getEffectiveLimitsMm();
    if (axis === 'X') {
      const next = this.state.wpos.x + deltaMm;
      if (next < -0.5 || next > limits.x + 0.5) {
        this.pushLog(
          'err',
          `Jog bloqueado: X=${next.toFixed(1)} mm ultrapassa o limite da máquina (0 a ${limits.x} mm).`
        );
        return;
      }
    } else if (axis === 'Y') {
      const next = this.state.wpos.y + deltaMm;
      if (next < -0.5 || next > limits.y + 0.5) {
        this.pushLog(
          'err',
          `Jog bloqueado: Y=${next.toFixed(1)} mm ultrapassa o limite da máquina (0 a ${limits.y} mm).`
        );
        return;
      }
    }
    await this.sendCommand(`$J=G91 G21 ${axis}${deltaMm.toFixed(2)} F${feedMmMin}`);
  }

  /**
   * Ensures Work Coordinate (0,0) coincides 1:1 with the physical Home position right after $H,
   * including on GRBL boards configured with negative machine space homing (e.g. MPos = -399,-399).
   */
  private async alignWorkOriginToHomeZero() {
    await this.sendCommand('G92.1', { silentLog: true });
    await sleep(140);
    await this.sendRealtimeByte('?');
    await sleep(180);

    if (Math.abs(this.state.wpos.x) > 0.5 || Math.abs(this.state.wpos.y) > 0.5) {
      const g10Ok = await this.sendCommand('G10 L20 P1 X0 Y0', { silentLog: true });
      if (!g10Ok) {
        await this.sendCommand('G92 X0 Y0', { silentLog: true });
      }
      await sleep(120);
      await this.sendRealtimeByte('?');
      await sleep(160);
      this.pushLog(
        'sys',
        'Espaço de máquina negativo compensado (G10 L20 P1 X0 Y0) — origem de trabalho fixada em (0.00, 0.00).'
      );
    }
  }

  public async home() {
    if (!this.state.connected || this.state.jobRunning) return;
    this.pushLog('sys', 'Executando Homing ($H) — buscando sensores de origem X0 Y0...');
    const ok = await this.sendCommand('$H');
    if (ok) {
      await this.alignWorkOriginToHomeZero();
      this.state.homed = true;
      this.state.alarmCode = null;
      this.emitState();
      if (this.lastSyncInfo) {
        this.emitHardwareSync({ ...this.lastSyncInfo, autoHomed: true });
      }
      this.pushLog('sys', 'Home concluído! A chapa virtual está alinhada exatamente com X=0.00, Y=0.00 da máquina.');
    } else if (this.eepromMap[22] === 0) {
      await this.sendCommand('G92 X0 Y0 Z0');
      await this.sendRealtimeByte('?');
      this.state.homed = true;
      this.emitState();
      if (this.lastSyncInfo) {
        this.emitHardwareSync({ ...this.lastSyncInfo, autoHomed: true });
      }
      this.pushLog('sys', 'Homing físico desativado ($22=0) — origem (0,0) fixada na posição atual.');
    }
  }

  public async setWorkOrigin() {
    if (!this.state.connected || this.state.jobRunning) return;
    await this.sendCommand('G92 X0 Y0 Z0');
    await this.sendRealtimeByte('?');
  }

  public async goToOrigin() {
    if (!this.state.connected || this.state.jobRunning) return;
    await this.sendCommand('G90 G0 X0 Y0');
  }

  /**
   * Fires a stationary low-power visible aiming laser dot compatible with GRBL 1.1 ($32=1),
   * MKS DLC32, GRBL-ESP32, FluidNC, and TwoTrees TTC/TC20 controllers.
   *
   * Critical GRBL 1.1 $32=1 rule: M3 is hard-interlocked OFF while modal motion is G0.
   * Switching to G1 F100 + M3 S<val> followed by a zero-net-displacement micro-pulse
   * (G91 G1 X0.01 / X-0.01) wakes the laser PWM timer and leaves M3+G1 latched ON.
   */
  private async fireStationaryAimDot(s: number): Promise<void> {
    await this.sendCommand('G21');
    await this.sendCommand('G90');
    await this.sendCommand('G1 F100');
    await this.sendCommand(`M3 S${s}`);
    await this.sendCommand('G91');
    await this.sendCommand(`G1 X0.01 Y0 F100 S${s}`);
    await this.sendCommand(`G1 X-0.01 Y0 F100 S${s}`);
    await this.sendCommand('G90');
  }

  private async turnOffAimLaser(): Promise<void> {
    await this.sendCommand('M5 S0');
    await this.sendCommand('G90');
    await this.sendCommand('G0');
  }

  public async toggleFocusAim(
    enable: boolean,
    machine: MachineProfile,
    powerPctOverride?: number
  ): Promise<boolean> {
    if (!this.state.connected || this.state.jobRunning) return false;
    const realSMax = this.state.sMax > 0 ? this.state.sMax : machine.sMax;
    if (enable) {
      if (this.state.status === 'Alarm') {
        this.pushLog('err', 'Máquina em Alarme — faça Home ($H) ou destrave ($X) antes de ligar o Ponto de Foco.');
        return false;
      }
      // Safe visual focus spot range 0.5%..10.0% (default 3.0% so 20W/40W diodes cross PWM threshold visibly)
      const safePct = Math.max(
        0.5,
        Math.min(10.0, powerPctOverride ?? Math.max(2.5, machine.frameMacroPowerPct ?? 3.0))
      );
      const s = Math.max(5, Math.min(realSMax, Math.round((safePct / 100) * realSMax)));
      await this.fireStationaryAimDot(s);
      this.pushLog('sys', `Ponto de foco visual LIGADO (${safePct.toFixed(1)}% · S${s} · modo G1+M3 $32=1).`);
      return true;
    } else {
      await this.turnOffAimLaser();
      this.pushLog('sys', 'Ponto de foco visual DESLIGADO (M5 S0).');
      return true;
    }
  }

  public isFramingActive(): boolean {
    return this.framingInProgress;
  }

  public async stopFraming() {
    this.framingAbortRequested = true;
    if (this.state.connected) {
      await this.turnOffAimLaser();
      this.pushLog('sys', 'Framing interrompido pelo operador (M5 S0).');
    }
  }

  public async readEeprom(): Promise<Record<number, number>> {
    if (!this.state.connected) return this.getEeprom();
    this.pollPaused = true;
    await this.sendCommand('$$');
    await sleep(600);
    this.pollPaused = false;
    return this.getEeprom();
  }

  public async writeEepromParam(code: number, value: number): Promise<void> {
    if (!this.state.connected || !Number.isFinite(code) || !Number.isFinite(value)) return;
    await this.sendCommand(`$${Math.round(code)}=${value}`);
    this.eepromMap[Math.round(code)] = value;
    this.emitEeprom();
  }

  public async restoreEepromBackup(entries: Record<number, number>): Promise<number> {
    if (!this.state.connected) return 0;
    const codes = Object.keys(entries)
      .map(Number)
      .filter((c) => Number.isFinite(c) && Number.isFinite(entries[c]))
      .sort((a, b) => a - b);
    let written = 0;
    for (const c of codes) {
      await this.writeEepromParam(c, entries[c]);
      written++;
    }
    this.pushLog('sys', `Backup EEPROM restaurado (${written} parâmetros gravados).`);
    return written;
  }

  public async runMacroLines(name: string, gcodeText: string): Promise<void> {
    if (!this.state.connected || this.state.jobRunning) return;
    const cmds = gcodeText
      .split(/\r?\n/)
      .map((l) => l.split(';')[0].trim())
      .filter((l) => l.length > 0);
    if (cmds.length === 0) return;
    this.pushLog('sys', `Executando macro "${name}" (${cmds.length} comando${cmds.length > 1 ? 's' : ''})`);
    for (const c of cmds) {
      const ok = await this.sendCommand(c);
      if (!ok) break;
    }
  }

  public async runFrame(
    boundsMm: { minX: number; minY: number; maxX: number; maxY: number },
    machine: MachineProfile,
    laserAimOn: boolean,
    options?: {
      startFrom?: StartFromMode;
      jobOrigin?: string;
      sheetHeightMm?: number;
      mode?: LaserFrameMode;
      powerPct?: number;
      speedMmMin?: number;
      contourPointsMm?: Point2D[];
      onCornerStep?: (cornerIndex: number | null) => void;
    }
  ) {
    if (!this.state.connected || this.state.jobRunning) return;
    if (this.state.status === 'Alarm') {
      this.pushLog('err', 'Máquina em Alarme — faça Home ($H) ou destrave ($X) antes do Framing.');
      return;
    }

    if (
      !Number.isFinite(boundsMm.minX) ||
      !Number.isFinite(boundsMm.maxX) ||
      !Number.isFinite(boundsMm.minY) ||
      !Number.isFinite(boundsMm.maxY) ||
      (Math.abs(boundsMm.maxX - boundsMm.minX) < 0.05 && Math.abs(boundsMm.maxY - boundsMm.minY) < 0.05)
    ) {
      this.pushLog('err', 'Nenhuma geometria ativa na chapa para executar o Framing.');
      return;
    }

    const startFrom = options?.startFrom ?? 'absolute';
    const jobOrigin = options?.jobOrigin ?? 'bottom-left';
    const frameMode: LaserFrameMode = options?.mode ?? 'rect';
    const limits = this.getEffectiveLimitsMm(machine);
    const originSheetH = options?.sheetHeightMm ?? machine.bedHeightMm;
    const realSMax = this.state.sMax > 0 ? this.state.sMax : machine.sMax;
    const safePct = Math.max(
      0.5,
      Math.min(10.0, options?.powerPct ?? Math.max(2.5, machine.frameMacroPowerPct ?? 3.0))
    );
    const s = laserAimOn
      ? Math.max(5, Math.min(realSMax, Math.round((safePct / 100) * realSMax)))
      : 0;

    const mapSheetPointToGrbl = (pt: Point2D): Point2D => {
      if (startFrom === 'absolute') {
        return {
          x: Math.max(0, Math.min(limits.x, pt.x)),
          y: Math.max(0, Math.min(limits.y, originSheetH - pt.y)),
        };
      }
      const bw = Math.max(0.5, boundsMm.maxX - boundsMm.minX);
      const bh = Math.max(0.5, boundsMm.maxY - boundsMm.minY);
      const col = jobOrigin.includes('left') ? 0 : jobOrigin.includes('right') ? 1 : 0.5;
      const row = jobOrigin.includes('bottom') ? 0 : jobOrigin.includes('top') ? 1 : 0.5;
      const ox = boundsMm.minX + bw * col;
      const oy = boundsMm.maxY - bh * row;
      return {
        x: pt.x - ox,
        y: oy - pt.y,
      };
    };

    const pBL = mapSheetPointToGrbl({ x: boundsMm.minX, y: boundsMm.maxY });
    const pBR = mapSheetPointToGrbl({ x: boundsMm.maxX, y: boundsMm.maxY });
    const pTR = mapSheetPointToGrbl({ x: boundsMm.maxX, y: boundsMm.minY });
    const pTL = mapSheetPointToGrbl({ x: boundsMm.minX, y: boundsMm.minY });

    const maxHwRate = Math.min(
      machine.rapidSpeedMmMin,
      Number.isFinite(this.eepromMap[110]) && this.eepromMap[110] > 100
        ? this.eepromMap[110]
        : machine.rapidSpeedMmMin,
      Number.isFinite(this.eepromMap[111]) && this.eepromMap[111] > 100
        ? this.eepromMap[111]
        : machine.rapidSpeedMmMin
    );
    const frameFeed = Math.max(
      400,
      Math.min(maxHwRate, Math.round(options?.speedMmMin ?? Math.min(2200, maxHwRate)))
    );

    this.framingAbortRequested = false;
    this.framingInProgress = true;

    try {
      const modeLabel =
        frameMode === 'contour'
          ? 'Contorno Real (Rubber-Band)'
          : frameMode === 'corners'
            ? '4 Cantos com Pausa'
            : 'Retangular';

      this.pushLog(
        'sys',
        `Framing ${modeLabel}: ${s > 0 ? `${safePct.toFixed(1)}% (S${s})` : 'Laser OFF'} @ ${frameFeed} mm/min`
      );

      await this.sendCommand('G21');
      await this.sendCommand('G90');
      await this.sendCommand('M5 S0');
      if (startFrom === 'current-position') {
        await this.sendCommand('G92 X0 Y0');
      }

      if (frameMode === 'corners') {
        const corners = [pBL, pBR, pTR, pTL];
        for (let i = 0; i < corners.length; i++) {
          if (this.framingAbortRequested) break;
          options?.onCornerStep?.(i);
          const c = corners[i];
          const okMove = await this.sendCommand(
            `G0 X${c.x.toFixed(2)} Y${c.y.toFixed(2)}`
          );
          if (!okMove || this.framingAbortRequested) break;
          if (s > 0) {
            await this.fireStationaryAimDot(s);
          }
          // Pause 1.2s at each corner so the operator visually inspects the physical sheet alignment
          for (let step = 0; step < 12; step++) {
            if (this.framingAbortRequested) break;
            await sleep(100);
          }
          await this.turnOffAimLaser();
        }
        options?.onCornerStep?.(null);
      } else {
        let traceLoop: Point2D[] = [pBL, pBR, pTR, pTL, pBL];
        if (
          frameMode === 'contour' &&
          options?.contourPointsMm &&
          options.contourPointsMm.length >= 3
        ) {
          const hull = computeConvexHull2D(options.contourPointsMm);
          if (hull.length >= 3) {
            const mapped = hull.map(mapSheetPointToGrbl);
            traceLoop = [...mapped, mapped[0]];
          }
        }

        const startPt = traceLoop[0];
        await this.sendCommand(`G0 X${startPt.x.toFixed(2)} Y${startPt.y.toFixed(2)}`);
        if (!this.framingAbortRequested && s > 0) {
          await this.sendCommand(`G1 F${frameFeed}`);
          await this.sendCommand(`M3 S${s}`);
        }
        for (let i = 1; i < traceLoop.length; i++) {
          if (this.framingAbortRequested) break;
          const pt = traceLoop[i];
          const cmd =
            s > 0
              ? `G1 X${pt.x.toFixed(2)} Y${pt.y.toFixed(2)} S${s} F${frameFeed}`
              : `G1 X${pt.x.toFixed(2)} Y${pt.y.toFixed(2)} F${frameFeed}`;
          const ok = await this.sendCommand(cmd);
          if (!ok) break;
        }
        await this.turnOffAimLaser();
      }

      if (startFrom === 'current-position') {
        await this.sendCommand('G0 X0 Y0');
        await this.sendCommand('G92.1');
      }
    } finally {
      this.framingInProgress = false;
      this.framingAbortRequested = false;
      options?.onCornerStep?.(null);
    }
  }

  /**
   * Pre-Flight Hard Limit & Parameter Guard (LaserGRBL Safety Layer):
   * - Preserves exact source line index for live 2D CAD highlighting
   * - Validates EVERY X/Y coordinate against real hardware EEPROM limits ($130/$131)
   * - Clamps S power to real $30 and F feedrate to real $110/$111 so motors are NEVER over-driven
   */
  private prepareAndValidateJob(
    lines: string[],
    options?: StartJobOptions
  ): {
    ok: boolean;
    error?: string;
    items: Array<{ cmd: string; sourceLineIdx: number; allowUnsupportedError: boolean }>;
  } {
    if (this.state.status === 'Alarm') {
      return {
        ok: false,
        error:
          'A máquina está em estado de ALARME. Clique em "Fazer Home ($H)" (ou destrave com $X) antes de iniciar o corte.',
        items: [],
      };
    }

    const machine = options?.machine;
    const startFrom = options?.startFrom ?? 'absolute';
    const limits = this.getEffectiveLimitsMm(machine);
    const realSMax = this.state.sMax > 0 ? this.state.sMax : machine?.sMax ?? 1000;
    const maxFeedX = Number.isFinite(this.eepromMap[110]) && this.eepromMap[110] > 50 ? this.eepromMap[110] : 12000;
    const maxFeedY = Number.isFinite(this.eepromMap[111]) && this.eepromMap[111] > 50 ? this.eepromMap[111] : 12000;
    const maxHardwareFeed = Math.min(maxFeedX, maxFeedY);

    const items: Array<{ cmd: string; sourceLineIdx: number; allowUnsupportedError: boolean }> = [];
    let isRelativeMode = false;
    let simX = startFrom === 'absolute' ? 0 : this.state.wpos.x;
    let simY = startFrom === 'absolute' ? 0 : this.state.wpos.y;
    const baseWposX = this.state.wpos.x;
    const baseWposY = this.state.wpos.y;
    let hasG92Shift = false;

    for (let srcIdx = 0; srcIdx < lines.length; srcIdx++) {
      const stripped = lines[srcIdx].split(';')[0].replace(/\(.*?\)/g, '').trim();
      if (!stripped) continue;

      const upper = stripped.toUpperCase();
      if (upper.includes('G91')) isRelativeMode = true;
      if (upper.includes('G90')) isRelativeMode = false;
      if (upper.startsWith('G92') && !upper.startsWith('G92.1')) {
        hasG92Shift = true;
        simX = 0;
        simY = 0;
      } else if (upper.startsWith('G92.1')) {
        hasG92Shift = false;
      }

      // Check for corrupted NaN / Infinity tokens
      if (/\bNAN\b|\bINFINITY\b/i.test(upper)) {
        return {
          ok: false,
          error: `Linha ${srcIdx + 1} contém coordenada inválida ("${stripped}"). Corte bloqueado por segurança.`,
          items: [],
        };
      }

      // Inspect motion coordinates X/Y against real machine travel limits ($130 x $131)
      const isMotion = /^(G0|G00|G1|G01|G2|G02|G3|G03)\b/i.test(upper);
      if (isMotion) {
        const xm = upper.match(/X(-?\d+(?:\.\d+)?)/);
        const ym = upper.match(/Y(-?\d+(?:\.\d+)?)/);
        const nx = xm ? parseFloat(xm[1]) : undefined;
        const ny = ym ? parseFloat(ym[1]) : undefined;

        if (nx !== undefined) simX = isRelativeMode ? simX + nx : nx;
        if (ny !== undefined) simY = isRelativeMode ? simY + ny : ny;

        const checkX = hasG92Shift ? baseWposX + simX : simX;
        const checkY = hasG92Shift ? baseWposY + simY : simY;

        if (!options?.allowOutOfBounds) {
          const tol = 0.5;
          if (startFrom === 'absolute') {
            if (checkX < -tol || checkX > limits.x + tol || checkY < -tol || checkY > limits.y + tol) {
              return {
                ok: false,
                error: `CORTE BLOQUEADO POR SEGURANÇA (Linha ${srcIdx + 1}): coordenada X=${checkX.toFixed(1)}, Y=${checkY.toFixed(1)} mm ultrapassa o limite real da máquina (${limits.x}×${limits.y} mm). Reposicione as peças dentro da chapa alinhada ao Home (0,0).`,
                items: [],
              };
            }
          } else if (this.state.homed && (checkX < -tol || checkX > limits.x + tol || checkY < -tol || checkY > limits.y + tol)) {
            return {
              ok: false,
              error: `CORTE BLOQUEADO POR SEGURANÇA (Linha ${srcIdx + 1}): a partir da posição atual (${baseWposX.toFixed(1)}, ${baseWposY.toFixed(1)}), o movimento atingiria X=${checkX.toFixed(1)}, Y=${checkY.toFixed(1)} mm, fora do limite da máquina (${limits.x}×${limits.y} mm).`,
              items: [],
            };
          }
        }
      }

      // Sanitize S power (never exceed real $30) and F feedrate (never exceed real $110/$111)
      let sanitized = stripped;
      if (machine?.postProcessor !== 'marlin') {
        sanitized = sanitized.replace(/\bS(\d+(?:\.\d+)?)/gi, (_m, num) => {
          const v = Math.max(0, Math.min(realSMax, Math.round(parseFloat(num))));
          return `S${v}`;
        });
      }
      sanitized = sanitized.replace(/\bF(\d+(?:\.\d+)?)/gi, (_m, num) => {
        const v = Math.max(10, Math.min(maxHardwareFeed, Math.round(parseFloat(num))));
        return `F${v}`;
      });

      const allowUnsupportedError = upper === 'M8' || upper === 'M9';
      items.push({ cmd: sanitized, sourceLineIdx: srcIdx, allowUnsupportedError });
    }

    if (items.length === 0) {
      return { ok: false, error: 'Nenhum comando G-Code executável encontrado no projeto.', items: [] };
    }

    return { ok: true, items };
  }

  /**
   * Streams G-code using the authentic LaserGRBL Character-Counting RX Buffer protocol:
   * - Never overflows GRBL's 128-byte serial RX buffer (strictly capped at 96 bytes in flight)
   * - Never times out long cut moves prematurely (waits for real `ok` from GRBL!)
   * - Tracks exact `activeLineIndex` & `activeLineText` in real time for 2D canvas highlighting
   * - Aborts immediately with M5 on any ALARM or critical GRBL error
   */
  public async startJob(lines: string[], options?: StartJobOptions): Promise<StartJobResult> {
    if (!this.state.connected) {
      return { ok: false, error: 'Conecte uma máquina USB ou GRBL Virtual antes de iniciar o corte.' };
    }
    if (this.state.jobRunning) {
      return { ok: false, error: 'Já existe um corte em andamento.' };
    }

    const prep = this.prepareAndValidateJob(lines, options);
    if (!prep.ok) {
      this.pushLog('err', prep.error || 'Falha na validação pré-corte.');
      return { ok: false, error: prep.error };
    }

    const executable = prep.items;
    this.jobAborted = false;
    this.jobAbortReason = null;
    this.lastJobStopInfo = null;
    this.state.jobRunning = true;
    this.state.jobPaused = false;
    this.state.status = 'Run';
    this.state.jobLineCurrent = 0;
    this.state.jobLineTotal = executable.length;
    this.state.activeLineIndex = executable[0]?.sourceLineIdx ?? -1;
    this.state.activeLineText = executable[0]?.cmd ?? '';
    this.emitState();

    const limits = this.getEffectiveLimitsMm(options?.machine);
    this.pushLog(
      'sys',
      `Transmissão LaserGRBL iniciada: ${executable.length} comandos validados (limite ${limits.x}×${limits.y} mm · $30=${this.state.sMax} · buffer seguro ${GRBL_SAFE_RX_BYTES}B).`
    );

    if (this.state.mode === 'web-serial') {
      // Reset any stale in-flight counter before streaming
      this.inFlight = [];
      this.inFlightBytes = 0;

      for (let i = 0; i < executable.length; i++) {
        if (this.jobAborted || !this.state.connected) break;

        while (this.state.jobPaused && !this.jobAborted && this.state.connected) {
          await sleep(100);
        }
        if (this.jobAborted || !this.state.connected) break;

        const item = executable[i];
        const payload = `${item.cmd}\n`;
        const payloadBytes = this.encoder.encode(payload);

        // Setup/system/modal commands run strictly synchronously (wait for buffer drain)
        const isSyncCommand = /^(\$|\bG92\b|\bG21\b|\bG90\b|\bM5\b|\bM8\b|\bM9\b)/i.test(item.cmd);

        while (
          !this.jobAborted &&
          this.state.connected &&
          (isSyncCommand
            ? this.inFlight.length > 0
            : this.inFlightBytes + payloadBytes.length > GRBL_SAFE_RX_BYTES ||
              this.inFlight.length >= GRBL_MAX_INFLIGHT_LINES)
        ) {
          await new Promise<void>((r) => this.bufferWakeResolvers.push(r));
        }

        if (this.jobAborted || !this.state.connected) break;

        const entry: InFlightLine = {
          bytes: payloadBytes.length,
          cmd: item.cmd,
          sourceLineIdx: item.sourceLineIdx,
          executableIndex: i,
          allowUnsupportedError: item.allowUnsupportedError,
        };
        this.inFlight.push(entry);
        this.inFlightBytes += payloadBytes.length;

        // Highlight first line immediately if queue was empty
        if (this.inFlight.length === 1) {
          this.state.activeLineIndex = item.sourceLineIdx;
          this.state.activeLineText = item.cmd;
          this.emitState();
        }

        // Write line cleanly through serialized TX queue
        await this.enqueueSerialBytes(payloadBytes);

        // If sync command, wait until GRBL sends `ok` for it before continuing
        if (isSyncCommand) {
          while (!this.jobAborted && this.state.connected && this.inFlight.includes(entry)) {
            await new Promise<void>((r) => this.bufferWakeResolvers.push(r));
          }
        }
      }

      // Wait for ALL remaining in-flight GRBL `ok` acknowledgements before completing!
      while (!this.jobAborted && this.state.connected && this.inFlight.length > 0) {
        await new Promise<void>((r) => this.bufferWakeResolvers.push(r));
      }

      // Wait briefly for GRBL motion planner to finish physical moves and return to Idle
      if (!this.jobAborted && this.state.connected) {
        for (let wait = 0; wait < 240; wait++) {
          if (this.jobAborted || !this.state.connected || this.getState().status === 'Idle') break;
          await sleep(150);
        }
      }

      this.finishJob();
      return this.jobAborted
        ? {
            ok: false,
            error: this.jobAbortReason || 'Corte interrompido.',
            stopInfo: this.getLastJobStopInfo() ?? undefined,
          }
        : { ok: true };
    }

    // Virtual GRBL streaming playback (with real-time line highlight!)
    let idx = 0;
    const step = () => {
      if (this.jobAborted) {
        this.finishJob();
        return;
      }
      if (this.state.jobPaused) {
        this.virtualJobTimer = window.setTimeout(step, 150);
        return;
      }
      const batch = Math.max(1, Math.min(4, Math.ceil(executable.length / 260)));
      for (let b = 0; b < batch && idx < executable.length; b++, idx++) {
        const cur = executable[idx];
        this.state.activeLineIndex = cur.sourceLineIdx;
        this.state.activeLineText = cur.cmd;
        this.executeVirtualCommand(cur.cmd);
      }
      this.state.jobLineCurrent = idx;
      this.emitState();

      if (idx >= executable.length) {
        this.finishJob();
      } else {
        this.virtualJobTimer = window.setTimeout(step, 40);
      }
    };
    step();
    return { ok: true };
  }

  private finishJob() {
    this.state.jobRunning = false;
    this.state.jobPaused = false;
    this.state.activeLineIndex = -1;
    this.state.activeLineText = '';
    this.state.liveSpindleS = 0;
    if (this.state.status !== 'Alarm') {
      this.state.status = this.state.connected ? 'Idle' : 'Offline';
    }
    this.emitState();
    if (!this.jobAborted) {
      this.pushLog('sys', 'Trabalho de corte laser concluído com segurança (M5).');
    }
  }

  public async pauseJob() {
    if (!this.state.jobRunning) return;
    this.state.jobPaused = true;
    this.state.status = 'Hold';
    this.emitState();
    await this.sendRealtimeByte('!');
    this.pushLog('sys', 'Feed Hold (!) — Trabalho pausado.');
  }

  public async resumeJob() {
    if (!this.state.jobRunning) return;
    this.state.jobPaused = false;
    this.state.status = 'Run';
    this.emitState();
    await this.sendRealtimeByte('~');
    this.pushLog('sys', 'Cycle Start (~) — Trabalho retomado.');
  }

  private async writeImmediateSafe(bytes: Uint8Array, timeoutMs = 450): Promise<void> {
    if (!this.writer || !this.state.connected || this.state.mode !== 'web-serial') return;
    try {
      await Promise.race([
        this.writer.write(bytes),
        new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
      ]);
    } catch {
      // ignore broken pipe errors during abort/reset
    }
  }

  /**
   * Clean Cut Cancellation:
   * Immediately stops the active laser job (synchronously clears UI/queue locks in 0ms),
   * sends GRBL Soft Reset (0x18) + M5 S0 + $X unlock with bounded timeouts so serial never hangs,
   * and returns the controller cleanly to Idle so the next cut can start immediately.
   */
  public async cancelJob(reason = 'Corte cancelado pelo operador.'): Promise<void> {
    if (this.state.jobRunning && !this.lastJobStopInfo) {
      this.recordJobStopSnapshot(reason, 'cancelled');
    }
    this.jobAborted = true;
    this.jobAbortReason = reason;
    this.framingAbortRequested = true;
    this.framingInProgress = false;

    if (this.virtualJobTimer !== null) {
      clearTimeout(this.virtualJobTimer);
      this.virtualJobTimer = null;
    }

    for (const item of this.inFlight) {
      item.resolveAck?.(false);
    }
    this.inFlight = [];
    this.inFlightBytes = 0;
    this.wakeBufferWaiters();

    // Synchronously release job state BEFORE any serial I/O so UI never freezes
    this.state.jobRunning = false;
    this.state.jobPaused = false;
    this.state.jobLineCurrent = 0;
    this.state.jobLineTotal = 0;
    this.state.activeLineIndex = -1;
    this.state.activeLineText = '';
    this.state.liveSpindleS = 0;
    this.state.liveFeedMmMin = 0;
    this.state.status = this.state.connected ? 'Idle' : 'Offline';
    this.state.alarmCode = null;
    this.emitState();

    // Flush any stalled TX queue chain so subsequent commands never deadlock
    this.txChain = Promise.resolve();

    if (this.state.connected && this.state.mode === 'web-serial') {
      await this.writeImmediateSafe(new Uint8Array([0x18]), 450); // Soft Reset (instant stop + laser off)
      await sleep(160);
      await this.writeImmediateSafe(this.encoder.encode('M5 S0\n'), 450);
      await sleep(80);
      await this.writeImmediateSafe(this.encoder.encode('$X\n'), 450); // Unlock post-reset alarm cleanly
      await sleep(60);
      await this.writeImmediateSafe(this.encoder.encode('G90\n'), 350);
      this.txChain = Promise.resolve();
      // Keep machine cleanly unlocked in Idle state
      this.state.status = this.state.connected ? 'Idle' : 'Offline';
      this.state.alarmCode = null;
      this.emitState();
    }

    this.pushLog('sys', `${reason} Laser desligado (M5) e máquina liberada em Idle.`);
  }

  public async emergencyStop() {
    if (this.state.jobRunning && !this.lastJobStopInfo) {
      this.recordJobStopSnapshot('Parada de emergência acionada pelo operador.', 'alarm');
    }
    this.jobAborted = true;
    this.jobAbortReason = 'Parada de emergência acionada pelo operador.';
    this.framingAbortRequested = true;
    this.framingInProgress = false;

    if (this.virtualJobTimer !== null) {
      clearTimeout(this.virtualJobTimer);
      this.virtualJobTimer = null;
    }
    for (const item of this.inFlight) {
      item.resolveAck?.(false);
    }
    this.inFlight = [];
    this.inFlightBytes = 0;
    this.wakeBufferWaiters();

    // Synchronously clear job state first so the app NEVER freezes waiting on USB serial
    this.state.jobRunning = false;
    this.state.jobPaused = false;
    this.state.jobLineCurrent = 0;
    this.state.jobLineTotal = 0;
    this.state.activeLineIndex = -1;
    this.state.activeLineText = '';
    this.state.liveSpindleS = 0;
    this.state.liveFeedMmMin = 0;
    this.state.status = this.state.connected ? 'Alarm' : 'Offline';
    this.state.alarmCode = this.state.connected ? 3 : null;
    this.emitState();

    this.txChain = Promise.resolve();

    if (this.state.connected && this.state.mode === 'web-serial') {
      await this.writeImmediateSafe(new Uint8Array([0x18]), 450); // GRBL Soft Reset
      await sleep(120);
      await this.writeImmediateSafe(this.encoder.encode('M5 S0\n'), 450);
      this.txChain = Promise.resolve();
    }

    this.pushLog(
      'err',
      'PARADA DE EMERGÊNCIA (0x18 + M5) — Laser desligado. Clique em "Destravar ($X)" ou "Fazer Home ($H)" para continuar.'
    );
  }

  public async adjustFeedOverride(delta: number) {
    this.state.feedOverridePct = Math.max(10, Math.min(200, this.state.feedOverridePct + delta));
    this.emitState();
    if (this.state.mode === 'web-serial') {
      await this.sendRealtimeByte(delta > 0 ? 0x91 : 0x92);
    }
  }

  public async adjustPowerOverride(delta: number) {
    this.state.powerOverridePct = Math.max(10, Math.min(200, this.state.powerOverridePct + delta));
    this.emitState();
    if (this.state.mode === 'web-serial') {
      await this.sendRealtimeByte(delta > 0 ? 0x9a : 0x9b);
    }
  }
}

export const grblController = new GrblController();
