import { GRBL_ALARM_DICT, GRBL_ERROR_DICT } from '../data/presets';
import { buildDefaultVirtualEeprom } from '../data/grblEepromCatalog';
import {
  ConsoleLogEntry,
  DetectedHardwareInfo,
  GrblMachineState,
  MachineProfile,
} from '../types/cad';
import { identifyUsbChip, parseGrblProbeResponses } from './machineAutoDetect';

type StateListener = (state: GrblMachineState) => void;
type LogListener = (entry: ConsoleLogEntry) => void;
type EepromListener = (eeprom: Record<number, number>) => void;

interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}

interface NavigatorWithSerial extends Navigator {
  serial?: {
    requestPort(): Promise<SerialPortLike>;
    getPorts?(): Promise<SerialPortLike[]>;
  };
}

function nowTime(): string {
  return new Date().toLocaleTimeString('pt-BR', { hour12: false });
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
 * Unified Hardware Driver for GRBL / grblHAL / FluidNC (TwoTrees TTC 450 Pro + TC20 20W)
 * Supports:
 * 1) Real USB Web Serial API (115200 baud, Chrome/Edge in standalone HTTPS tab)
 * 2) Built-in Virtual GRBL Simulator (full DRO, Jog X/Y/Z, Frame, $32=1, Streaming, Pause/Resume/Stop)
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
    alarmCode: null,
  };

  private stateListeners = new Set<StateListener>();
  private logListeners = new Set<LogListener>();
  private eepromListeners = new Set<EepromListener>();
  private eepromMap: Record<number, number> = {};

  private serialPort: SerialPortLike | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private encoder = new TextEncoder();
  private decoder = new TextDecoder();
  private readLoopActive = false;
  private pollTimer: number | null = null;

  private okResolvers: Array<() => void> = [];
  private probeCaptureBuffer: string[] | null = null;
  private jobAborted = false;
  private virtualJobTimer: number | null = null;
  private virtualWorkOffset = { x: 0, y: 0, z: 0 };

  public isWebSerialSupported(): boolean {
    return typeof navigator !== 'undefined' && Boolean((navigator as NavigatorWithSerial).serial);
  }

  public getState(): GrblMachineState {
    return { ...this.state, mpos: { ...this.state.mpos }, wpos: { ...this.state.wpos } };
  }

  public getEeprom(): Record<number, number> {
    return { ...this.eepromMap };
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

  private emitState() {
    const snap = this.getState();
    this.stateListeners.forEach((fn) => fn(snap));
  }

  private emitEeprom() {
    const snap = this.getEeprom();
    this.eepromListeners.forEach((fn) => fn(snap));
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

  public async connectWebSerial(machine: MachineProfile): Promise<{ ok: boolean; error?: string }> {
    const nav = navigator as NavigatorWithSerial;
    if (!nav.serial) {
      return {
        ok: false,
        error:
          'Web Serial API indisponível neste navegador. Use Google Chrome ou Microsoft Edge em aba própria HTTPS, ou use a Controladora GRBL Virtual.',
      };
    }

    try {
      await this.disconnect();
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: machine.baudRate });

      this.serialPort = port;
      this.writer = port.writable ? port.writable.getWriter() : null;
      this.reader = port.readable ? port.readable.getReader() : null;

      this.state = {
        ...this.state,
        connected: true,
        mode: 'web-serial',
        portLabel: `USB Serial · ${machine.baudRate} baud`,
        status: 'Idle',
        sMax: machine.sMax,
        alarmCode: null,
      };
      this.emitState();
      this.pushLog('sys', `Conectado via Web Serial (${machine.baudRate} baud) — ${machine.name}`);

      this.readLoopActive = true;
      void this.startReadLoop();

      // Request initial GRBL version & parameters
      await this.sendCommand('$I');
      await this.sendCommand('$$');
      this.pollTimer = window.setInterval(() => {
        if (this.state.connected && this.state.mode === 'web-serial') {
          void this.sendRealtimeByte('?');
        }
      }, 300);

      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const friendly = msg.includes('policy') || msg.includes('disallowed')
        ? 'O navegador bloqueou a porta USB dentro deste iframe de pré-visualização. Abra o app em uma aba própria (URL publicada) para conectar via USB, ou use o Modo Simulador GRBL Virtual.'
        : msg.includes('No port selected')
        ? 'Nenhuma porta serial selecionada.'
        : `Erro ao abrir porta serial: ${msg}`;
      this.pushLog('err', friendly);
      return { ok: false, error: friendly };
    }
  }

  /**
   * Automatically identifies the connected USB Laser or CNC machine:
   * 1) Inspects USB Vendor/Product ID (CH340, CP210x, FTDI, ESP32, STM32, Arduino)
   * 2) Queries firmware build info ($I) and EEPROM settings ($$: $30 S-Max, $32 Laser vs CNC, $130/$131/$132 bed size)
   */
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
        this.probeCaptureBuffer = [];
        if (this.writer) {
          await this.writer.write(this.encoder.encode('$I\n'));
          await new Promise((r) => setTimeout(r, 320));
          await this.writer.write(this.encoder.encode('$$\n'));
          await new Promise((r) => setTimeout(r, 950));
        }
        const captured = [...this.probeCaptureBuffer];
        this.probeCaptureBuffer = null;
        return parseGrblProbeResponses({
          rawLines: captured,
          usbVendorId: info.usbVendorId,
          usbProductId: info.usbProductId,
          portLabel: this.state.portLabel,
        });
      }

      // Check previously granted USB ports first, or prompt user to pick USB device
      let port: SerialPortLike | null = null;
      if (nav.serial.getPorts) {
        const existingPorts = await nav.serial.getPorts();
        if (existingPorts.length > 0) {
          port = existingPorts[0];
        }
      }

      if (!port) {
        if (options?.silentExistingOnly) {
          return {
            status: 'not-found',
            detectedAt: new Date().toISOString(),
            portLabel: 'Nenhuma máquina autorizada ainda',
            equipmentType: 'diode',
            needsWattageConfirmation: true,
            summary: 'Clique em "Identificar Máquina (USB)" para autorizar a porta serial da sua Laser ou CNC.',
            rawLines: [],
          };
        }
        port = await nav.serial.requestPort();
      }

      await this.disconnect();
      await port.open({ baudRate });

      const info = port.getInfo ? port.getInfo() : {};
      const chipLabel = identifyUsbChip(info.usbVendorId, info.usbProductId);

      this.serialPort = port;
      this.writer = port.writable ? port.writable.getWriter() : null;
      this.reader = port.readable ? port.readable.getReader() : null;

      this.state = {
        ...this.state,
        connected: true,
        mode: 'web-serial',
        portLabel: `${chipLabel} · ${baudRate} baud`,
        status: 'Idle',
        alarmCode: null,
      };
      this.emitState();
      this.pushLog('sys', `Sondando hardware conectado em ${chipLabel} (${baudRate} baud)...`);

      this.probeCaptureBuffer = [];
      this.readLoopActive = true;
      void this.startReadLoop();

      // Give USB-UART boards (Arduino/MKS) a short moment to emit boot banner, then query $I and $$
      await new Promise((r) => setTimeout(r, 350));
      if (this.writer) {
        await this.writer.write(this.encoder.encode('$I\n'));
        await new Promise((r) => setTimeout(r, 350));
        await this.writer.write(this.encoder.encode('$$\n'));
        await new Promise((r) => setTimeout(r, 950));
      }

      const captured = [...this.probeCaptureBuffer];
      this.probeCaptureBuffer = null;

      this.pollTimer = window.setInterval(() => {
        if (this.state.connected && this.state.mode === 'web-serial') {
          void this.sendRealtimeByte('?');
        }
      }, 300);

      const detected = parseGrblProbeResponses({
        rawLines: captured,
        usbVendorId: info.usbVendorId,
        usbProductId: info.usbProductId,
        portLabel: this.state.portLabel,
      });

      this.pushLog('sys', detected.summary);
      return detected;
    } catch (err) {
      this.probeCaptureBuffer = null;
      const msg = err instanceof Error ? err.message : String(err);
      const isPolicy = msg.includes('policy') || msg.includes('disallowed');
      const isCanceled = msg.includes('No port selected');

      return {
        status: isCanceled ? 'not-found' : isPolicy ? 'unavailable' : 'error',
        detectedAt: new Date().toISOString(),
        portLabel: isCanceled ? 'Seleção cancelada' : 'USB bloqueado / erro',
        equipmentType: 'diode',
        needsWattageConfirmation: true,
        summary: isPolicy
          ? 'O navegador bloqueou acesso USB dentro do preview em iframe. Abra o app em uma aba própria ou configure sua máquina manualmente abaixo.'
          : isCanceled
            ? 'Nenhuma porta USB foi selecionada. Você pode tentar novamente ou configurar sua máquina manualmente abaixo.'
            : `Não foi possível identificar automaticamente (${msg}). Informe os dados da sua máquina abaixo.`,
        rawLines: [],
      };
    }
  }

  public connectVirtual(machine: MachineProfile) {
    void this.disconnect();
    this.virtualWorkOffset = { x: 0, y: 0, z: 0 };
    this.state = {
      connected: true,
      mode: 'virtual',
      portLabel: `GRBL Virtual · ${machine.name}`,
      status: 'Idle',
      mpos: { x: 0, y: 0, z: 0 },
      wpos: { x: 0, y: 0, z: 0 },
      feedOverridePct: 100,
      powerOverridePct: 100,
      laserModeEnabled: true,
      sMax: machine.sMax,
      jobRunning: false,
      jobPaused: false,
      jobLineCurrent: 0,
      jobLineTotal: 0,
      alarmCode: null,
    };
    this.eepromMap = buildDefaultVirtualEeprom(machine);
    this.emitState();
    this.emitEeprom();
    this.pushLog('sys', `Controladora GRBL 1.1h Virtual iniciada (${machine.bedWidthMm}×${machine.bedHeightMm}×${machine.zTravelMm} mm)`);
    this.pushLog('rx', `Grbl 1.1h [TwoTrees TTC 450 Pro / TC20 Virtual] '$' for help`);
    this.pushLog('rx', `$30=${machine.sMax} | $32=${machine.laserMode ? 1 : 0} (EEPROM carregada)`);
  }

  public async disconnect() {
    this.jobAborted = true;
    this.readLoopActive = false;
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
    this.okResolvers.forEach((r) => r());
    this.okResolvers = [];

    this.state = {
      ...this.state,
      connected: false,
      mode: 'disconnected',
      portLabel: 'Desconectado',
      status: 'Offline',
      jobRunning: false,
      jobPaused: false,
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
        this.pushLog('err', `Conexão serial interrompida: ${err instanceof Error ? err.message : String(err)}`);
        void this.disconnect();
      }
    }
  }

  private handleIncomingSerialLine(line: string) {
    if (this.probeCaptureBuffer && !line.startsWith('<')) {
      this.probeCaptureBuffer.push(line);
    }
    if (line.startsWith('<') && line.endsWith('>')) {
      this.parseGrblStatusReport(line);
      return;
    }
    if (line === 'ok') {
      const next = this.okResolvers.shift();
      if (next) next();
      return;
    }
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
        } else if (code === 30) {
          this.state.sMax = val;
          this.emitState();
        }
      }
    }
    const alarmMatch = line.match(/ALARM:(\d+)/i);
    if (alarmMatch) {
      this.state.status = 'Alarm';
      this.state.alarmCode = parseInt(alarmMatch[1], 10);
      this.state.jobRunning = false;
      this.emitState();
    }
    this.pushLog(line.toLowerCase().startsWith('error') || alarmMatch ? 'err' : 'rx', line);
  }

  private parseGrblStatusReport(report: string) {
    // Example: <Idle|MPos:0.000,0.000,0.000|FS:0,0|Ov:100,100,100>
    const inner = report.slice(1, -1);
    const parts = inner.split('|');
    const st = parts[0] as GrblMachineState['status'];
    if (['Idle', 'Run', 'Hold', 'Home', 'Alarm', 'Check'].includes(st)) {
      this.state.status = st;
    }
    for (const part of parts.slice(1)) {
      if (part.startsWith('MPos:')) {
        const [x, y, z] = part.slice(5).split(',').map(Number);
        if (Number.isFinite(x)) {
          this.state.mpos = { x, y, z: z || 0 };
          this.state.wpos = {
            x: Number((x - this.virtualWorkOffset.x).toFixed(2)),
            y: Number((y - this.virtualWorkOffset.y).toFixed(2)),
            z: Number(((z || 0) - this.virtualWorkOffset.z).toFixed(2)),
          };
        }
      } else if (part.startsWith('WPos:')) {
        const [x, y, z] = part.slice(5).split(',').map(Number);
        if (Number.isFinite(x)) {
          this.state.wpos = { x, y, z: z || 0 };
        }
      }
    }
    this.emitState();
  }

  private async sendRealtimeByte(charOrCode: string | number) {
    if (!this.state.connected) return;
    if (this.state.mode === 'web-serial' && this.writer) {
      const byte = typeof charOrCode === 'number' ? new Uint8Array([charOrCode]) : this.encoder.encode(charOrCode);
      await this.writer.write(byte);
    }
  }

  public async sendCommand(cmd: string): Promise<void> {
    const clean = cmd.trim();
    if (!clean || !this.state.connected) return;

    this.pushLog('tx', clean);

    if (this.state.mode === 'web-serial' && this.writer) {
      const ack = new Promise<void>((resolve) => {
        this.okResolvers.push(resolve);
        window.setTimeout(resolve, 4000);
      });
      await this.writer.write(this.encoder.encode(`${clean}\n`));
      await ack;
      return;
    }

    // Virtual GRBL execution
    this.executeVirtualCommand(clean);
  }

  private executeVirtualCommand(raw: string) {
    const cmd = raw.split(';')[0].trim().toUpperCase();
    if (!cmd) return;

    if (cmd === '$H') {
      this.state.mpos = { x: 0, y: 0, z: 0 };
      this.state.wpos = {
        x: -this.virtualWorkOffset.x,
        y: -this.virtualWorkOffset.y,
        z: -this.virtualWorkOffset.z,
      };
      this.state.alarmCode = null;
      this.state.status = 'Idle';
      this.pushLog('rx', 'ok (Homing concluído em X0 Y0 Z0)');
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
      if (code === 30) this.state.sMax = val;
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
        this.state.mpos.x = Number(Math.max(0, Math.min(460, this.state.mpos.x + dx)).toFixed(2));
        this.state.mpos.y = Number(Math.max(0, Math.min(460, this.state.mpos.y + dy)).toFixed(2));
        this.state.mpos.z = Number(Math.max(-80, Math.min(80, this.state.mpos.z + dz)).toFixed(2));
      }
      this.state.wpos = {
        x: Number((this.state.mpos.x - this.virtualWorkOffset.x).toFixed(2)),
        y: Number((this.state.mpos.y - this.virtualWorkOffset.y).toFixed(2)),
        z: Number((this.state.mpos.z - this.virtualWorkOffset.z).toFixed(2)),
      };
      this.pushLog('rx', 'ok');
    } else if (cmd.startsWith('G0') || cmd.startsWith('G1')) {
      const xm = cmd.match(/X(-?\d+(?:\.\d+)?)/);
      const ym = cmd.match(/Y(-?\d+(?:\.\d+)?)/);
      const zm = cmd.match(/Z(-?\d+(?:\.\d+)?)/);
      if (xm) this.state.wpos.x = Number(parseFloat(xm[1]).toFixed(2));
      if (ym) this.state.wpos.y = Number(parseFloat(ym[1]).toFixed(2));
      if (zm) this.state.wpos.z = Number(parseFloat(zm[1]).toFixed(2));
      this.state.mpos = {
        x: Number((this.state.wpos.x + this.virtualWorkOffset.x).toFixed(2)),
        y: Number((this.state.wpos.y + this.virtualWorkOffset.y).toFixed(2)),
        z: Number((this.state.wpos.z + this.virtualWorkOffset.z).toFixed(2)),
      };
    } else {
      this.pushLog('rx', 'ok');
    }
    this.emitState();
  }

  public async jog(axis: 'X' | 'Y' | 'Z', deltaMm: number, feedMmMin = 1500) {
    await this.sendCommand(`$J=G91 G21 ${axis}${deltaMm.toFixed(2)} F${feedMmMin}`);
  }

  public async home() {
    await this.sendCommand('$H');
  }

  public async setWorkOrigin() {
    await this.sendCommand('G92 X0 Y0 Z0');
  }

  public async goToOrigin() {
    await this.sendCommand('G90 G0 X0 Y0');
  }

  public async toggleFocusAim(enable: boolean, machine: MachineProfile) {
    if (enable) {
      const s = Math.max(5, Math.round((machine.frameMacroPowerPct / 100) * machine.sMax));
      await this.sendCommand(`M3 S${s}`);
    } else {
      await this.sendCommand('M5');
    }
  }

  public async readEeprom(): Promise<Record<number, number>> {
    if (!this.state.connected) return this.getEeprom();
    await this.sendCommand('$$');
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
      await this.sendCommand(c);
    }
  }

  public async runFrame(
    boundsMm: { minX: number; minY: number; maxX: number; maxY: number },
    machine: MachineProfile,
    laserAimOn: boolean,
    options?: { startFrom?: 'absolute' | 'current-position' | 'user-origin'; jobOrigin?: string }
  ) {
    const startFrom = options?.startFrom ?? 'absolute';
    const jobOrigin = options?.jobOrigin ?? 'bottom-left';
    const s = laserAimOn ? Math.max(5, Math.round((machine.frameMacroPowerPct / 100) * machine.sMax)) : 0;

    let x0: number;
    let x1: number;
    let y0: number;
    let y1: number;

    if (startFrom === 'absolute') {
      x0 = Math.max(0, boundsMm.minX);
      x1 = Math.min(machine.bedWidthMm, boundsMm.maxX);
      y0 = Math.max(0, machine.bedHeightMm - boundsMm.maxY);
      y1 = Math.min(machine.bedHeightMm, machine.bedHeightMm - boundsMm.minY);
    } else {
      const bw = Math.max(0.5, boundsMm.maxX - boundsMm.minX);
      const bh = Math.max(0.5, boundsMm.maxY - boundsMm.minY);
      const col = jobOrigin.includes('left') ? 0 : jobOrigin.includes('right') ? 1 : 0.5;
      const row = jobOrigin.includes('bottom') ? 0 : jobOrigin.includes('top') ? 1 : 0.5;
      x0 = -bw * col;
      x1 = bw * (1 - col);
      y0 = -bh * row;
      y1 = bh * (1 - row);
    }

    this.pushLog(
      'sys',
      `Executando Frame (${(x1 - x0).toFixed(1)}×${(y1 - y0).toFixed(1)} mm · ${
        startFrom === 'absolute' ? 'Absoluto' : `Âncora ${jobOrigin}`
      })`
    );
    const cmds = [
      'G21',
      'G90',
      ...(startFrom === 'current-position' ? ['G92 X0 Y0'] : []),
      `G0 X${x0.toFixed(2)} Y${y0.toFixed(2)}`,
      ...(s > 0 ? [`M3 S${s}`] : []),
      `G1 X${x1.toFixed(2)} Y${y0.toFixed(2)} F${machine.rapidSpeedMmMin}`,
      `G1 X${x1.toFixed(2)} Y${y1.toFixed(2)}`,
      `G1 X${x0.toFixed(2)} Y${y1.toFixed(2)}`,
      `G1 X${x0.toFixed(2)} Y${y0.toFixed(2)}`,
      'M5',
      ...(startFrom === 'current-position' ? ['G0 X0 Y0', 'G92.1'] : []),
    ];
    for (const c of cmds) {
      await this.sendCommand(c);
    }
  }

  public async startJob(lines: string[]) {
    if (!this.state.connected || this.state.jobRunning) return;
    const executable = lines
      .map((l) => l.split(';')[0].trim())
      .filter((l) => l.length > 0);
    if (executable.length === 0) return;

    this.jobAborted = false;
    this.state.jobRunning = true;
    this.state.jobPaused = false;
    this.state.status = 'Run';
    this.state.jobLineCurrent = 0;
    this.state.jobLineTotal = executable.length;
    this.emitState();
    this.pushLog('sys', `Iniciando transmissão de ${executable.length} linhas de G-Code...`);

    if (this.state.mode === 'web-serial') {
      for (let i = 0; i < executable.length; i++) {
        if (this.jobAborted) break;
        while (this.state.jobPaused && !this.jobAborted) {
          await new Promise((r) => setTimeout(r, 120));
        }
        if (this.jobAborted) break;
        await this.sendCommand(executable[i]);
        this.state.jobLineCurrent = i + 1;
        this.emitState();
      }
      this.finishJob();
      return;
    }

    // Virtual GRBL streaming playback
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
      const batch = Math.max(1, Math.ceil(executable.length / 180));
      for (let b = 0; b < batch && idx < executable.length; b++, idx++) {
        this.executeVirtualCommand(executable[idx]);
      }
      this.state.jobLineCurrent = idx;
      this.emitState();

      if (idx >= executable.length) {
        this.finishJob();
      } else {
        this.virtualJobTimer = window.setTimeout(step, 45);
      }
    };
    step();
  }

  private finishJob() {
    this.state.jobRunning = false;
    this.state.jobPaused = false;
    this.state.status = this.state.connected ? 'Idle' : 'Offline';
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

  public async emergencyStop() {
    this.jobAborted = true;
    if (this.virtualJobTimer !== null) {
      clearTimeout(this.virtualJobTimer);
      this.virtualJobTimer = null;
    }
    await this.sendRealtimeByte(0x18); // GRBL Soft Reset
    await this.sendCommand('M5');
    this.state.jobRunning = false;
    this.state.jobPaused = false;
    this.state.status = this.state.connected ? 'Alarm' : 'Offline';
    this.state.alarmCode = 3;
    this.emitState();
    this.pushLog('err', 'PARADA DE EMERGÊNCIA (0x18 + M5) — Laser desligado. Faça Homing ($H) antes de continuar.');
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
