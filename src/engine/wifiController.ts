import { WifiControllerConfig } from '../types/cad';

export const DEFAULT_WIFI_CONFIG: WifiControllerConfig = {
  host: '192.168.4.1',
  wsPort: 81,
  protocol: 'fluidnc',
};

export interface WifiUploadResult {
  ok: boolean;
  message: string;
  filename?: string;
}

type LogCallback = (msg: string) => void;

/**
 * Browser WebSocket + HTTP MicroSD client for FluidNC, GRBL_ESP32, and MKS DLC32 Wi-Fi controllers.
 */
export class WifiGrblController {
  private ws: WebSocket | null = null;
  private connected = false;
  private activeConfig: WifiControllerConfig = DEFAULT_WIFI_CONFIG;
  private listeners = new Set<LogCallback>();

  public subscribe(cb: LogCallback): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(msg: string) {
    this.listeners.forEach((cb) => cb(msg));
  }

  public isConnected(): boolean {
    return this.connected && this.ws?.readyState === WebSocket.OPEN;
  }

  public getConfig(): WifiControllerConfig {
    return this.activeConfig;
  }

  public async connect(config: WifiControllerConfig): Promise<{ ok: boolean; message: string }> {
    this.disconnect();
    this.activeConfig = config;
    const host = config.host.trim();
    if (!host) {
      return { ok: false, message: 'Informe o IP ou hostname da controladora Wi-Fi.' };
    }
    const url = `ws://${host}:${config.wsPort || 81}/`;

    return new Promise((resolve) => {
      let settled = false;
      const done = (ok: boolean, message: string) => {
        if (settled) return;
        settled = true;
        resolve({ ok, message });
      };

      try {
        const ws = new WebSocket(url);
        this.ws = ws;

        const timer = setTimeout(() => {
          if (!settled) {
            try {
              ws.close();
            } catch {
              // ignore
            }
            done(
              false,
              `Tempo esgotado conectando em ${url}. Verifique se está na mesma rede Wi-Fi da placa (ex.: FluidNC / MKS DLC32).`
            );
          }
        }, 4500);

        ws.onopen = () => {
          clearTimeout(timer);
          this.connected = true;
          this.emit(`[Wi-Fi] Conectado a ${url}`);
          done(true, `Conectado via WebSocket em ${url}`);
        };

        ws.onmessage = (ev) => {
          const text = typeof ev.data === 'string' ? ev.data.trim() : '';
          if (text) this.emit(text);
        };

        ws.onerror = () => {
          clearTimeout(timer);
          this.connected = false;
          done(
            false,
            `Falha de conexão WebSocket em ${url}. Se o app estiver em HTTPS, o navegador bloqueia ws:// (mixed content) — use localhost HTTP ou upload direto via SD.`
          );
        };

        ws.onclose = () => {
          this.connected = false;
          this.emit('[Wi-Fi] Sessão encerrada.');
        };
      } catch (err) {
        done(
          false,
          `Erro ao abrir WebSocket (${url}): ${err instanceof Error ? err.message : String(err)}`
        );
      }
    });
  }

  public sendCommand(cmd: string): boolean {
    if (!this.isConnected() || !this.ws) return false;
    const clean = cmd.endsWith('\n') ? cmd : `${cmd}\n`;
    this.ws.send(clean);
    return true;
  }

  public disconnect(): void {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.connected = false;
  }

  /**
   * Uploads a G-Code file directly to the controller MicroSD via ESP3D/FluidNC HTTP `/upload` endpoint.
   */
  public async uploadGCodeToMicroSd(
    gcode: string,
    filename: string,
    config: WifiControllerConfig = this.activeConfig,
    autoRunAfterUpload = false
  ): Promise<WifiUploadResult> {
    const host = config.host.trim();
    if (!host) {
      return { ok: false, message: 'Informe o IP da controladora para envio ao MicroSD.' };
    }
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.nc$/i, '') + '.nc';
    const endpoint = `http://${host}/upload`;

    try {
      const form = new FormData();
      form.append('path', '/');
      form.append('myfile[]', new Blob([gcode], { type: 'text/plain' }), safeName);

      const res = await fetch(endpoint, {
        method: 'POST',
        body: form,
      });

      if (!res.ok) {
        return {
          ok: false,
          message: `A controladora respondeu HTTP ${res.status} em ${endpoint}. Verifique se o cartão MicroSD está inserido.`,
        };
      }

      if (autoRunAfterUpload && this.isConnected()) {
        this.sendCommand(`$SD/Run=/${safeName}`);
      }

      return {
        ok: true,
        filename: safeName,
        message: autoRunAfterUpload
          ? `Arquivo /${safeName} gravado no MicroSD e iniciado via $SD/Run.`
          : `Arquivo /${safeName} enviado para o MicroSD (${endpoint}).`,
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        message: `Bloqueio de rede ou CORS ao enviar para ${endpoint} (${reason}). Certifique-se de estar na mesma rede local e com firmware FluidNC/ESP3D acessível.`,
      };
    }
  }
}

export const wifiGrblController = new WifiGrblController();
