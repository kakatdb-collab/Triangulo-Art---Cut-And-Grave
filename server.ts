import 'dotenv/config';
import crypto from 'crypto';
import http from 'http';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const app = express();

app.use(express.json({ limit: '10mb' }));

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const LASER_ENGINEER_SYSTEM = `Você é o Engenheiro de IA sênior do Cut And Grave — uma suíte profissional de CAD/CAM, validação mecânica e controle direto de máquinas laser inspirada no LightBurn e nos padrões dos 11 repositórios de referência (CNC Craft, OpenPostPro, OpenCAMStudio/chipload, LaserGRBL, cnc-simulator, GRBL v1.1+, gSender, CNCjs, UGS e ioSender).

Hardware principal padrão do usuário:
- Máquina: TwoTrees TTC 450 Pro (área útil 460 × 460 × 80 mm, ESP32 GRBL, 115200 baud, eixo Z motorizado T8 com Z-Step por passe).
- Módulo Laser: TwoTrees TC20 20W óptico (450 nm, ponto comprimido 0,08 mm, foco fixo 8 mm com bloco de calibração, Air Assist integrado).

Regras físicas e CAM que você sempre respeita:
- GRBL v1.1+ Laser Mode ($32=1), potência dinâmica M4 (evita cantos queimados), $30=1000, desligamento automático em G0.
- Compensação de kerf: macho/tab = nominal + kerf - folga; fêmea/slot = nominal - kerf + folga.
- Ordem de corte: furos e encaixes internos sempre antes dos contornos externos (Hole Nesting).
- Referências típicas para laser diodo 20W (TC20) com Air Assist:
  * MDF 3mm: 300-350 mm/min, 90-100%, 1 passe (kerf ~0.12-0.15 mm)
  * MDF 6mm: 160-200 mm/min, 100%, 2 passes com Z-Step -1.5 mm (kerf ~0.16-0.20 mm)
  * Compensado 3mm: 380-450 mm/min, 85-95%, 1 passe (kerf ~0.11-0.14 mm)
  * Compensado 6mm: 180-220 mm/min, 100%, 2 passes com Z-Step -1.5 mm
  * Acrílico Preto/Escuro 3mm: 200-240 mm/min, 95-100%, 1 passe (atenção: laser diodo 450nm NÃO corta acrílico transparente puro sem revestimento!)
  * Couro 2mm: 450-600 mm/min, 75-85%, 1 passe
  * Gravação MDF/Madeira: 2500-4000 mm/min, 25-45%

Responda sempre em português do Brasil, de forma objetiva, técnica e prática. Nunca invente parâmetros inseguros.`;

app.post('/api/ai/copilot', async (req, res) => {
  try {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Chave GEMINI_API_KEY não configurada no servidor. Verifique Settings > Secrets.',
      });
    }

    const { prompt, history, context, imageBase64, imageMimeType } = req.body ?? {};
    if (typeof prompt !== 'string' || !prompt.trim()) {
      return res.status(400).json({ error: 'Prompt obrigatório.' });
    }
    if (prompt.length > 6000) {
      return res.status(400).json({ error: 'Prompt excede o limite de 6000 caracteres.' });
    }

    const contextSummary = context ? `\n\nContexto atual do workspace Cut And Grave:\n${JSON.stringify(context, null, 2)}` : '';
    const historyText = Array.isArray(history) && history.length > 0
      ? `\n\nHistórico recente da conversa:\n${history
          .slice(-6)
          .map((m: { role?: string; text?: string }) => `${m.role === 'user' ? 'Usuário' : 'Engenheiro'}: ${String(m.text ?? '').slice(0, 800)}`)
          .join('\n')}`
      : '';

    const fullPrompt = `${prompt.trim()}${contextSummary}${historyText}

Retorne um JSON válido seguindo estritamente o schema fornecido.
- Se o usuário pedir para criar ou ajustar uma caixa, organizador, gabinete ou estrutura com encaixes, preencha "boxSpec" com valores realistas em milímetros dentro da área útil da máquina.
- Se o usuário pedir um desenho vetorial simples (ex.: chaveiro, suporte, engrenagem, placa, logotipo geométrico), preencha "svgSnippet" com um SVG limpo em milímetros usando cores padrão LightBurn (#FF0000 para corte, #0000FF para gravação, #00AA00 para marcação).
- Caso seja apenas uma consulta técnica, diagnóstico ou explicação de GRBL/kerf, deixe "boxSpec" e "svgSnippet" omitidos ou vazios.`;

    const inputContent: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
    > = [];

    if (typeof imageBase64 === 'string' && imageBase64.length > 10 && typeof imageMimeType === 'string') {
      inputContent.push({
        type: 'image',
        mime_type: imageMimeType,
        data: imageBase64,
      });
    }
    inputContent.push({ type: 'text', text: fullPrompt });

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      system_instruction: LASER_ENGINEER_SYSTEM,
      input: inputContent,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            reply: {
              type: 'string',
              description: 'Resposta clara e técnica em português para o usuário.',
            },
            actionSummary: {
              type: 'string',
              description: 'Resumo curto da ação aplicável (opcional).',
            },
            boxSpec: {
              type: 'object',
              description: 'Especificação paramétrica opcional para gerar/atualizar caixa no canvas.',
              properties: {
                name: { type: 'string' },
                widthMm: { type: 'number' },
                depthMm: { type: 'number' },
                heightMm: { type: 'number' },
                lidType: { type: 'string', enum: ['open', 'finger', 'sliding', 'hinged'] },
                fingerWidthMm: { type: 'number' },
                dividersX: { type: 'integer' },
                dividersY: { type: 'integer' },
                fitMode: { type: 'string', enum: ['press', 'slip', 'glue'] },
                engraveLabel: { type: 'string' },
              },
              required: ['widthMm', 'depthMm', 'heightMm', 'lidType'],
            },
            svgSnippet: {
              type: 'string',
              description: 'SVG vetorial completo opcional em mm (#FF0000 corte, #0000FF gravação, #00AA00 marcação).',
            },
            recommendedParams: {
              type: 'object',
              description: 'Sugestão opcional de calibração para a camada de corte atual.',
              properties: {
                kerfMm: { type: 'number' },
                cutSpeedMmMin: { type: 'number' },
                cutPowerPct: { type: 'number' },
                cutPasses: { type: 'integer' },
                zStepMm: { type: 'number' },
              },
              required: ['kerfMm', 'cutSpeedMmMin', 'cutPowerPct'],
            },
          },
          required: ['reply'],
        },
      },
    });

    const rawText = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(rawText);
    return res.json(parsed);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro interno ao consultar a IA.';
    console.error('[/api/ai/copilot]', message);
    return res.status(500).json({ error: message });
  }
});

app.post('/api/ai/validate-audit', async (req, res) => {
  try {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Chave GEMINI_API_KEY não configurada no servidor. Verifique Settings > Secrets.',
      });
    }

    const { projectSummary, deterministicIssues, material, machine, canvasImageBase64 } = req.body ?? {};
    if (!projectSummary) {
      return res.status(400).json({ error: 'Resumo do projeto obrigatório para auditoria.' });
    }

    const prompt = `Faça uma auditoria mecânica e de manufaturabilidade para corte laser do projeto abaixo.
Analise encaixes, folgas de kerf, fragilidade estrutural, ordem de corte, compatibilidade com o material e com o equipamento configurado.

Material atual: ${JSON.stringify(material ?? {})}
Máquina atual: ${JSON.stringify(machine ?? {})}
Resumo geométrico do projeto: ${JSON.stringify(projectSummary)}
Alertas determinísticos encontrados pelo motor CAD: ${JSON.stringify(deterministicIssues ?? [])}

Retorne um JSON estruturado rigoroso com veredito prático, riscos mecânicos reais, análise de encaixe (furos/rasgos/kerf) e recomendações objetivas para evitar perda de chapa.`;

    const inputContent: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
    > = [];

    if (typeof canvasImageBase64 === 'string' && canvasImageBase64.length > 50) {
      inputContent.push({
        type: 'image',
        mime_type: 'image/png',
        data: canvasImageBase64,
      });
    }
    inputContent.push({ type: 'text', text: prompt });

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      system_instruction: LASER_ENGINEER_SYSTEM,
      input: inputContent,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            verdict: {
              type: 'string',
              enum: ['approved', 'caution', 'blocked'],
              description: 'Aprovado para corte, atenção recomendada ou bloqueado por risco mecânico.',
            },
            summary: { type: 'string', description: 'Parecer executivo em 2-3 frases.' },
            fitAnalysis: {
              type: 'string',
              description: 'Análise detalhada da compatibilidade entre espessura, kerf, furos e encaixes.',
            },
            mechanicalRisks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  severity: { type: 'string', enum: ['critical', 'warning', 'info'] },
                  detail: { type: 'string' },
                  fix: { type: 'string' },
                },
                required: ['title', 'severity', 'detail', 'fix'],
              },
            },
            recommendations: {
              type: 'array',
              items: { type: 'string' },
            },
            suggestedKerfMm: { type: 'number' },
            suggestedCutSpeedMmMin: { type: 'number' },
            suggestedCutPowerPct: { type: 'number' },
          },
          required: ['verdict', 'summary', 'fitAnalysis', 'mechanicalRisks', 'recommendations'],
        },
      },
    });

    const rawText = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(rawText);
    return res.json(parsed);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro interno na auditoria mecânica IA.';
    console.error('[/api/ai/validate-audit]', message);
    return res.status(500).json({ error: message });
  }
});

// ============================================================================
// Real-Time Remote Cut Monitoring Relay (SSE + Snapshot fallback)
// Stores only latest compressed frame & telemetry in memory (never in Firestore)
// ============================================================================

interface LiveMonitorTelemetry {
  status: string;
  wpos: { x: number; y: number; z: number };
  progressPct: number;
  jobLineCurrent: number;
  jobLineTotal: number;
  machineName: string;
  projectName: string;
  sheetLabel: string;
  instanceLabel: string;
  updatedAt: string;
}

interface LiveMonitorRecord {
  sessionId: string;
  shareToken: string;
  hostSecret: string;
  frameDataUrl: string | null;
  telemetry: LiveMonitorTelemetry;
  listeners: Set<express.Response>;
  lastActivityMs: number;
  createdAt: string;
}

const MAX_LIVE_SESSIONS = 60;
const SESSION_TTL_MS = 15 * 60 * 1000;
const MAX_FRAME_BYTES = 320_000;
const VALID_FRAME_REGEX = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/;
const VALID_SESSION_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;

const liveMonitorSessions = new Map<string, LiveMonitorRecord>();

function safeTokenEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

function sanitizeLabel(val: unknown, fallback: string, maxLen = 120): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim().slice(0, maxLen);
  return trimmed || fallback;
}

function broadcastMonitorUpdate(record: LiveMonitorRecord) {
  const payload = JSON.stringify({
    frameDataUrl: record.frameDataUrl,
    telemetry: record.telemetry,
    viewers: record.listeners.size,
  });
  const chunk = `event: update\ndata: ${payload}\n\n`;
  for (const res of record.listeners) {
    try {
      res.write(chunk);
    } catch {
      record.listeners.delete(res);
    }
  }
}

function closeMonitorSession(record: LiveMonitorRecord, reason = 'closed') {
  const chunk = `event: ended\ndata: ${JSON.stringify({ reason })}\n\n`;
  for (const res of record.listeners) {
    try {
      res.write(chunk);
      res.end();
    } catch {
      // ignore broken pipe
    }
  }
  record.listeners.clear();
  liveMonitorSessions.delete(record.sessionId);
}

setInterval(() => {
  const now = Date.now();
  for (const record of liveMonitorSessions.values()) {
    if (now - record.lastActivityMs > SESSION_TTL_MS) {
      closeMonitorSession(record, 'timeout');
    }
  }
}, 60_000).unref();

app.post('/api/monitor/session', (req, res) => {
  if (liveMonitorSessions.size >= MAX_LIVE_SESSIONS) {
    // Evict oldest inactive session if capacity reached
    let oldest: LiveMonitorRecord | null = null;
    for (const r of liveMonitorSessions.values()) {
      if (!oldest || r.lastActivityMs < oldest.lastActivityMs) oldest = r;
    }
    if (oldest) closeMonitorSession(oldest, 'evicted');
  }

  const body = req.body ?? {};
  const sessionId = `mon-${crypto.randomBytes(8).toString('hex')}`;
  const shareToken = crypto.randomBytes(24).toString('hex');
  const hostSecret = crypto.randomBytes(24).toString('hex');
  const nowIso = new Date().toISOString();

  const record: LiveMonitorRecord = {
    sessionId,
    shareToken,
    hostSecret,
    frameDataUrl: null,
    telemetry: {
      status: sanitizeLabel(body.status, 'Idle', 20),
      wpos: { x: 0, y: 0, z: 0 },
      progressPct: 0,
      jobLineCurrent: 0,
      jobLineTotal: 0,
      machineName: sanitizeLabel(body.machineName, 'TwoTrees TTC 450 Pro', 100),
      projectName: sanitizeLabel(body.projectName, 'Projeto Cut And Grave', 120),
      sheetLabel: sanitizeLabel(body.sheetLabel, 'Chapa 1', 60),
      instanceLabel: sanitizeLabel(body.instanceLabel, 'Estação Principal', 60),
      updatedAt: nowIso,
    },
    listeners: new Set(),
    lastActivityMs: Date.now(),
    createdAt: nowIso,
  };

  liveMonitorSessions.set(sessionId, record);
  return res.json({ sessionId, shareToken, hostSecret });
});

app.post('/api/monitor/:sessionId/push', (req, res) => {
  const { sessionId } = req.params;
  if (!VALID_SESSION_ID_REGEX.test(sessionId)) {
    return res.status(400).json({ error: 'ID de sessão inválido.' });
  }
  const record = liveMonitorSessions.get(sessionId);
  if (!record) {
    return res.status(404).json({ error: 'Sessão de monitoramento encerrada ou inexistente.' });
  }

  const hostSecret = String(req.header('x-host-secret') ?? '');
  if (!safeTokenEqual(hostSecret, record.hostSecret)) {
    return res.status(403).json({ error: 'Token de transmissão inválido.' });
  }

  const { frameDataUrl, telemetry } = req.body ?? {};

  if (typeof frameDataUrl === 'string' && frameDataUrl.length > 0) {
    if (frameDataUrl.length > MAX_FRAME_BYTES || !VALID_FRAME_REGEX.test(frameDataUrl)) {
      return res.status(400).json({ error: 'Frame de imagem inválido ou acima do limite permitido.' });
    }
    record.frameDataUrl = frameDataUrl;
  }

  if (telemetry && typeof telemetry === 'object') {
    const t = telemetry as Partial<LiveMonitorTelemetry>;
    record.telemetry = {
      status: sanitizeLabel(t.status, record.telemetry.status, 20),
      wpos: {
        x: Number.isFinite(Number(t.wpos?.x)) ? Number(t.wpos?.x) : record.telemetry.wpos.x,
        y: Number.isFinite(Number(t.wpos?.y)) ? Number(t.wpos?.y) : record.telemetry.wpos.y,
        z: Number.isFinite(Number(t.wpos?.z)) ? Number(t.wpos?.z) : record.telemetry.wpos.z,
      },
      progressPct: Math.max(
        0,
        Math.min(100, Number.isFinite(Number(t.progressPct)) ? Number(t.progressPct) : record.telemetry.progressPct)
      ),
      jobLineCurrent: Math.max(0, Math.round(Number(t.jobLineCurrent) || 0)),
      jobLineTotal: Math.max(0, Math.round(Number(t.jobLineTotal) || 0)),
      machineName: sanitizeLabel(t.machineName, record.telemetry.machineName, 100),
      projectName: sanitizeLabel(t.projectName, record.telemetry.projectName, 120),
      sheetLabel: sanitizeLabel(t.sheetLabel, record.telemetry.sheetLabel, 60),
      instanceLabel: sanitizeLabel(t.instanceLabel, record.telemetry.instanceLabel, 60),
      updatedAt: new Date().toISOString(),
    };
  } else {
    record.telemetry.updatedAt = new Date().toISOString();
  }

  record.lastActivityMs = Date.now();
  broadcastMonitorUpdate(record);

  return res.json({ ok: true, viewers: record.listeners.size });
});

app.get('/api/monitor/:sessionId/stream', (req, res) => {
  const { sessionId } = req.params;
  if (!VALID_SESSION_ID_REGEX.test(sessionId)) {
    return res.status(400).json({ error: 'ID de sessão inválido.' });
  }
  const record = liveMonitorSessions.get(sessionId);
  if (!record) {
    return res.status(404).json({ error: 'Transmissão encerrada ou não encontrada.' });
  }

  const providedKey = String(req.query.k ?? '');
  if (!safeTokenEqual(providedKey, record.shareToken)) {
    return res.status(403).json({ error: 'Chave de acesso ao monitoramento inválida.' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  record.listeners.add(res);
  record.lastActivityMs = Date.now();

  const initialPayload = JSON.stringify({
    frameDataUrl: record.frameDataUrl,
    telemetry: record.telemetry,
    viewers: record.listeners.size,
  });
  res.write(`event: update\ndata: ${initialPayload}\n\n`);

  const keepAlive = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch {
      clearInterval(keepAlive);
      record.listeners.delete(res);
    }
  }, 20_000);

  req.on('close', () => {
    clearInterval(keepAlive);
    record.listeners.delete(res);
  });
});

app.get('/api/monitor/:sessionId/snapshot', (req, res) => {
  const { sessionId } = req.params;
  if (!VALID_SESSION_ID_REGEX.test(sessionId)) {
    return res.status(400).json({ error: 'ID de sessão inválido.' });
  }
  const record = liveMonitorSessions.get(sessionId);
  if (!record) {
    return res.status(404).json({ live: false, error: 'Transmissão encerrada ou não encontrada.' });
  }
  const providedKey = String(req.query.k ?? '');
  if (!safeTokenEqual(providedKey, record.shareToken)) {
    return res.status(403).json({ live: false, error: 'Chave de acesso inválida.' });
  }
  return res.json({
    live: true,
    frameDataUrl: record.frameDataUrl,
    telemetry: record.telemetry,
    viewers: record.listeners.size,
  });
});

app.delete('/api/monitor/:sessionId', (req, res) => {
  const { sessionId } = req.params;
  if (!VALID_SESSION_ID_REGEX.test(sessionId)) {
    return res.status(400).json({ error: 'ID de sessão inválido.' });
  }
  const record = liveMonitorSessions.get(sessionId);
  if (!record) {
    return res.json({ ok: true });
  }
  const hostSecret = String(req.header('x-host-secret') ?? '');
  const shareKey = String(req.query.k ?? '');
  if (!safeTokenEqual(hostSecret, record.hostSecret) && !safeTokenEqual(shareKey, record.shareToken)) {
    return res.status(403).json({ error: 'Sem permissão para encerrar esta transmissão.' });
  }
  closeMonitorSession(record, 'host-stopped');
  return res.json({ ok: true });
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', app: 'Cut And Grave', activeStreams: liveMonitorSessions.size });
});

async function startServer() {
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    if (hmrDisabled) {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Cut And Grave server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
