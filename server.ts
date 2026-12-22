import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import { getApps, initializeApp as initializeAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import * as webpush from 'web-push';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const parsedPort = Number(process.env.PORT);
const PORT = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 3000;
const app = express();

app.use(express.json({ limit: '10mb' }));

// Initialize Firebase Admin SDK strictly for cryptographic ID token verification (zero IAM keys needed)
const adminApp =
  getApps().length > 0
    ? getApps()[0]
    : initializeAdminApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAdminAuth(adminApp);

// Configure Web Push (VAPID) keys: use env secrets when configured, or generate ephemeral in-memory pair
const vapidKeys =
  process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
    ? {
        publicKey: process.env.VAPID_PUBLIC_KEY.trim(),
        privateKey: process.env.VAPID_PRIVATE_KEY.trim(),
      }
    : webpush.generateVAPIDKeys();
const vapidSubject = (process.env.VAPID_SUBJECT || 'mailto:alerts@cutandgrave.app').trim();
try {
  webpush.setVapidDetails(vapidSubject, vapidKeys.publicKey, vapidKeys.privateKey);
} catch (err) {
  console.warn('[WebPush] Failed to configure VAPID details:', err instanceof Error ? err.message : err);
}

interface AuthedRequest extends express.Request {
  uid?: string;
}

async function requireFirebaseAuth(
  req: AuthedRequest,
  res: express.Response,
  next: express.NextFunction
) {
  const authHeader = req.header('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Token de autenticação obrigatório.' });
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.length > 4096) {
    return res.status(401).json({ error: 'Token de autenticação inválido.' });
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.uid = decoded.uid;
    return next();
  } catch {
    return res.status(401).json({ error: 'Sessão expirada ou token inválido.' });
  }
}

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const AI_MODEL_CHAIN = ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'] as const;

function isTransientAiError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  const status = typeof (err as { status?: unknown })?.status === 'number'
    ? (err as { status: number }).status
    : undefined;
  return (
    status === 503 ||
    status === 502 ||
    status === 504 ||
    status === 429 ||
    /\b(503|502|504|429)\b/.test(msg) ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('unavailable') ||
    msg.includes('temporarily') ||
    msg.includes('resource_exhausted') ||
    msg.includes('timeout') ||
    msg.includes('econnreset')
  );
}

function formatAiRouteError(err: unknown, fallbackMsg: string): { status: number; error: string } {
  const raw = err instanceof Error ? err.message : String(err ?? fallbackMsg);
  const lower = raw.toLowerCase();
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || /\b403\b/.test(lower)) {
    return {
      status: 403,
      error: 'Chave de IA inválida ou sem permissão. Verifique GEMINI_API_KEY em Settings > Secrets.',
    };
  }
  if (
    /\b503\b/.test(lower) ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('unavailable')
  ) {
    return {
      status: 503,
      error:
        'Os servidores de IA estão com pico temporário de demanda no momento. Aguarde alguns segundos e clique em tentar novamente.',
    };
  }
  if (/\b429\b/.test(lower) || lower.includes('resource_exhausted')) {
    return {
      status: 429,
      error:
        'Limite temporário de requisições da IA atingido. Aguarde alguns instantes e tente novamente.',
    };
  }
  return { status: 500, error: raw || fallbackMsg };
}

interface ResilientInteractionParams {
  system_instruction?: string;
  input:
    | string
    | Array<{ type: 'text'; text: string } | { type: 'image'; mime_type: string; data: string }>;
  store?: boolean;
  response_format?: {
    type: 'text';
    mime_type: 'application/json';
    schema?: Record<string, unknown>;
  };
}

interface NonStreamInteractionResult {
  output_text?: string;
}

async function createAiInteractionResilient(
  ai: GoogleGenAI,
  params: ResilientInteractionParams
): Promise<NonStreamInteractionResult> {
  let lastErr: unknown;
  for (let i = 0; i < AI_MODEL_CHAIN.length; i++) {
    const model = AI_MODEL_CHAIN[i];
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await ai.interactions.create({
          model,
          system_instruction: params.system_instruction,
          input: params.input,
          store: params.store ?? false,
          response_format: params.response_format,
        });
        return res as NonStreamInteractionResult;
      } catch (err) {
        lastErr = err;
        const transient = isTransientAiError(err);
        console.warn(
          `[AI Fallback] model=${model} attempt=${attempt + 1} failed (${transient ? 'transient' : 'fatal'}):`,
          err instanceof Error ? err.message : err
        );
        if (!transient) {
          throw err;
        }
        // Brief backoff before retrying same model or failing over to next model
        const delayMs = attempt === 0 ? 550 : 900;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        // On high demand / 503, switch to next model immediately on second try instead of hammering same model
        if (attempt === 0 && i < AI_MODEL_CHAIN.length - 1) {
          break;
        }
      }
    }
  }
  throw lastErr ?? new Error('Falha temporária nos modelos de IA.');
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

    const interaction = await createAiInteractionResilient(ai, {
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
    const formatted = formatAiRouteError(err, 'Erro interno ao consultar a IA.');
    console.error('[/api/ai/copilot]', err instanceof Error ? err.message : err);
    return res.status(formatted.status).json({ error: formatted.error });
  }
});

app.post('/api/ai/analyze-import', async (req, res) => {
  try {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Chave GEMINI_API_KEY não configurada no servidor. Verifique Settings > Secrets.',
      });
    }

    const {
      panelsSummary,
      referenceContext,
      blueprintImageBase64,
      referencePhotoBase64,
      referencePhotoMimeType,
    } = req.body ?? {};

    if (!panelsSummary || !Array.isArray(panelsSummary.pieces) || panelsSummary.pieces.length === 0) {
      return res.status(400).json({ error: 'Resumo das peças importadas é obrigatório para análise IA.' });
    }

    const safeMime =
      typeof referencePhotoMimeType === 'string' && /^image\/(jpeg|png|webp)$/i.test(referencePhotoMimeType)
        ? referencePhotoMimeType
        : 'image/jpeg';

    const hasPhoto = typeof referencePhotoBase64 === 'string' && referencePhotoBase64.length > 50;
    const hasBlueprint = typeof blueprintImageBase64 === 'string' && blueprintImageBase64.length > 50;

    const cleanContext = {
      description: typeof referenceContext?.description === 'string' ? referenceContext.description.slice(0, 800) : '',
      caliperThicknessMm:
        typeof referenceContext?.caliperThicknessMm === 'number' && Number.isFinite(referenceContext.caliperThicknessMm)
          ? referenceContext.caliperThicknessMm
          : null,
      targetWidthMm:
        typeof referenceContext?.targetWidthMm === 'number' && Number.isFinite(referenceContext.targetWidthMm)
          ? referenceContext.targetWidthMm
          : null,
      targetDepthMm:
        typeof referenceContext?.targetDepthMm === 'number' && Number.isFinite(referenceContext.targetDepthMm)
          ? referenceContext.targetDepthMm
          : null,
      targetHeightMm:
        typeof referenceContext?.targetHeightMm === 'number' && Number.isFinite(referenceContext.targetHeightMm)
          ? referenceContext.targetHeightMm
          : null,
      mechanicalNotes:
        typeof referenceContext?.mechanicalNotes === 'string' ? referenceContext.mechanicalNotes.slice(0, 800) : '',
    };

    const prompt = `Você é um engenheiro especialista em CAD/CAM para corte a laser e CNC analisando um projeto externo recém-importado.
${hasBlueprint ? 'A primeira imagem é o MAPA 2D NUMERADO das peças importadas (P1, P2, ... com dimensões em mm; vermelho = corte, azul = gravação, verde = marcação).' : ''}
${hasPhoto ? 'A imagem fotográfica mostra a FOTO DE REFERÊNCIA do projeto pronto montado.' : 'Nenhuma foto do produto pronto foi anexada; baseie-se no mapa 2D, dimensões e ficha técnica.'}

Ficha de referência fornecida pelo usuário:
${JSON.stringify(cleanContext)}

Resumo geométrico exato extraído do arquivo importado:
${JSON.stringify(panelsSummary)}

Regras obrigatórias de engenharia:
1. Identifique cada peça P1..Pn com um nome claro em português (ex: "Base", "Lateral Esquerda", "Tampa", "Divisória Frontal", "Suporte") e escolha o melhor modo de remontagem 3D ('box', 'slotted', 'stacked' ou 'flat').
2. Compare as peças importadas com a foto de referência e a descrição: aponte em photoComparisonChecks se todas as peças batem ('ok'), se falta alguma peça ('missing_part'), se há peças sobrando/duplicadas ('extra_part'), se encaixes divergem ('fit_mismatch') ou se há risco de orientação ('orientation_warning').
3. Verifique se existem traços internos de arte/texto/detalhe que estão como 'cut' mas deveriam ser 'engrave' ou 'score' (ou vice-versa) e liste em layerReclassifications apenas quando houver forte indício real. Nunca reclassifique o contorno externo principal de uma peça para gravação.
4. Verifique se a escala do arquivo precisa de correção (ex: cm/polegadas/DPI ou divergência clara frente às dimensões finais esperadas). Só marque scaleCorrection.needed = true se o fator diferir de 1.0 em pelo menos 3%.
5. REGRA DE FOLGA DE FUROS E RASGOS: se o usuário informou espessura real medida no paquímetro (caliperThicknessMm), os rasgos e furos de encaixe NUNCA podem ficar menores que a espessura real da madeira. Sempre recomende folga positiva segura (entre 0.06 mm e 0.25 mm, ex: 0.08 mm para encaixe firme ou 0.15 mm para peça móvel/deslizante).
6. Sugira parâmetros práticos de corte CAM (kerfMm, cutSpeedMmMin, cutPowerPct, cutPasses e cutOrderNotes) compatíveis com o material e potência do laser informados.

Retorne estritamente JSON válido conforme o schema.`;

    const inputContent: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
    > = [];

    if (hasBlueprint) {
      inputContent.push({
        type: 'image',
        mime_type: 'image/png',
        data: blueprintImageBase64,
      });
    }
    if (hasPhoto) {
      inputContent.push({
        type: 'image',
        mime_type: safeMime,
        data: referencePhotoBase64,
      });
    }
    inputContent.push({ type: 'text', text: prompt });

    const interaction = await createAiInteractionResilient(ai, {
      system_instruction: LASER_ENGINEER_SYSTEM,
      input: inputContent,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            projectSummary: {
              type: 'string',
              description: 'Resumo objetivo em português (2-3 frases) do que é o projeto e estado dos vetores.',
            },
            recommendedReassemblyMode: {
              type: 'string',
              enum: ['box', 'slotted', 'stacked', 'flat'],
            },
            reassemblyReason: { type: 'string' },
            pieceAssignments: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  pieceIndex: { type: 'integer', description: 'Índice 1-based P1..Pn' },
                  suggestedName: { type: 'string' },
                  structuralRole: { type: 'string' },
                },
                required: ['pieceIndex', 'suggestedName', 'structuralRole'],
              },
            },
            photoComparisonChecks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  status: {
                    type: 'string',
                    enum: ['ok', 'missing_part', 'extra_part', 'fit_mismatch', 'orientation_warning'],
                  },
                  title: { type: 'string' },
                  detail: { type: 'string' },
                  panelLabel: { type: 'string' },
                },
                required: ['status', 'title', 'detail'],
              },
            },
            layerReclassifications: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  pieceIndex: { type: 'integer' },
                  panelLabel: { type: 'string' },
                  targetScope: {
                    type: 'string',
                    enum: ['internal_paths', 'all_paths', 'non_cut_detail', 'open_paths'],
                  },
                  fromRole: { type: 'string', enum: ['cut', 'engrave', 'score', 'any'] },
                  toRole: { type: 'string', enum: ['cut', 'engrave', 'score'] },
                  reason: { type: 'string' },
                },
                required: ['targetScope', 'toRole', 'reason'],
              },
            },
            scaleCorrection: {
              type: 'object',
              properties: {
                needed: { type: 'boolean' },
                factor: { type: 'number' },
                reason: { type: 'string' },
              },
              required: ['needed', 'factor', 'reason'],
            },
            slotFitAdjustment: {
              type: 'object',
              properties: {
                needed: { type: 'boolean' },
                caliperThicknessMm: { type: 'number' },
                recommendedClearanceMm: { type: 'number' },
                reason: { type: 'string' },
              },
              required: ['needed', 'caliperThicknessMm', 'recommendedClearanceMm', 'reason'],
            },
            camRecommendations: {
              type: 'object',
              properties: {
                kerfMm: { type: 'number' },
                cutSpeedMmMin: { type: 'number' },
                cutPowerPct: { type: 'number' },
                cutPasses: { type: 'integer' },
                cutOrderNotes: { type: 'string' },
              },
            },
          },
          required: [
            'projectSummary',
            'recommendedReassemblyMode',
            'reassemblyReason',
            'pieceAssignments',
            'photoComparisonChecks',
            'layerReclassifications',
          ],
        },
      },
    });

    const rawText = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(rawText);

    const clampNum = (v: unknown, min: number, max: number): number | undefined => {
      const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
      if (!Number.isFinite(n) || n <= 0) return undefined;
      return Number(Math.max(min, Math.min(max, n)).toFixed(3));
    };

    const validMode =
      parsed?.recommendedReassemblyMode === 'box' ||
      parsed?.recommendedReassemblyMode === 'slotted' ||
      parsed?.recommendedReassemblyMode === 'stacked' ||
      parsed?.recommendedReassemblyMode === 'flat'
        ? parsed.recommendedReassemblyMode
        : 'box';

    const sanitized = {
      projectSummary:
        typeof parsed?.projectSummary === 'string'
          ? parsed.projectSummary
          : 'Análise de importação concluída.',
      recommendedReassemblyMode: validMode,
      reassemblyReason:
        typeof parsed?.reassemblyReason === 'string' ? parsed.reassemblyReason : '',
      pieceAssignments: Array.isArray(parsed?.pieceAssignments)
        ? parsed.pieceAssignments
            .filter(
              (a: Record<string, unknown>) =>
                typeof a?.pieceIndex === 'number' && typeof a?.suggestedName === 'string'
            )
            .slice(0, 48)
        : [],
      photoComparisonChecks: Array.isArray(parsed?.photoComparisonChecks)
        ? parsed.photoComparisonChecks.slice(0, 12)
        : [],
      layerReclassifications: Array.isArray(parsed?.layerReclassifications)
        ? parsed.layerReclassifications
            .filter(
              (r: Record<string, unknown>) =>
                (r?.toRole === 'cut' || r?.toRole === 'engrave' || r?.toRole === 'score') &&
                typeof r?.targetScope === 'string'
            )
            .slice(0, 12)
        : [],
      scaleCorrection: parsed?.scaleCorrection
        ? {
            needed: Boolean(parsed.scaleCorrection.needed),
            factor: clampNum(parsed.scaleCorrection.factor, 0.05, 30) ?? 1,
            reason:
              typeof parsed.scaleCorrection.reason === 'string'
                ? parsed.scaleCorrection.reason
                : '',
          }
        : undefined,
      slotFitAdjustment: parsed?.slotFitAdjustment
        ? {
            needed: Boolean(parsed.slotFitAdjustment.needed),
            caliperThicknessMm:
              clampNum(parsed.slotFitAdjustment.caliperThicknessMm, 1.2, 20) ??
              cleanContext.caliperThicknessMm ??
              panelsSummary.detectedThicknessMm ??
              3,
            recommendedClearanceMm:
              clampNum(parsed.slotFitAdjustment.recommendedClearanceMm, 0.06, 0.35) ?? 0.08,
            reason:
              typeof parsed.slotFitAdjustment.reason === 'string'
                ? parsed.slotFitAdjustment.reason
                : '',
          }
        : undefined,
      camRecommendations: parsed?.camRecommendations
        ? {
            kerfMm: clampNum(parsed.camRecommendations.kerfMm, 0.05, 0.5),
            cutSpeedMmMin: clampNum(parsed.camRecommendations.cutSpeedMmMin, 60, 6000),
            cutPowerPct: clampNum(parsed.camRecommendations.cutPowerPct, 10, 100),
            cutPasses: clampNum(parsed.camRecommendations.cutPasses, 1, 10)
              ? Math.round(clampNum(parsed.camRecommendations.cutPasses, 1, 10)!)
              : undefined,
            cutOrderNotes:
              typeof parsed.camRecommendations.cutOrderNotes === 'string'
                ? parsed.camRecommendations.cutOrderNotes
                : undefined,
          }
        : undefined,
    };

    return res.json(sanitized);
  } catch (err) {
    const formatted = formatAiRouteError(err, 'Erro interno na análise IA de importação.');
    console.error('[/api/ai/analyze-import]', err instanceof Error ? err.message : err);
    return res.status(formatted.status).json({ error: formatted.error });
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

    const {
      projectSummary,
      deterministicIssues,
      material,
      machine,
      canvasImageBase64,
      referenceContext,
      referencePhotoBase64,
      referencePhotoMimeType,
    } = req.body ?? {};
    if (!projectSummary) {
      return res.status(400).json({ error: 'Resumo do projeto obrigatório para auditoria.' });
    }

    const hasCanvas = typeof canvasImageBase64 === 'string' && canvasImageBase64.length > 50;
    const hasRefPhoto = typeof referencePhotoBase64 === 'string' && referencePhotoBase64.length > 50;
    const safeRefMime =
      typeof referencePhotoMimeType === 'string' && /^image\/(jpeg|png|webp)$/i.test(referencePhotoMimeType)
        ? referencePhotoMimeType
        : 'image/jpeg';

    const cleanContext = referenceContext
      ? {
          description:
            typeof referenceContext.description === 'string' ? referenceContext.description.slice(0, 800) : '',
          caliperThicknessMm:
            typeof referenceContext.caliperThicknessMm === 'number' &&
            Number.isFinite(referenceContext.caliperThicknessMm)
              ? referenceContext.caliperThicknessMm
              : null,
          targetWidthMm:
            typeof referenceContext.targetWidthMm === 'number' ? referenceContext.targetWidthMm : null,
          targetDepthMm:
            typeof referenceContext.targetDepthMm === 'number' ? referenceContext.targetDepthMm : null,
          targetHeightMm:
            typeof referenceContext.targetHeightMm === 'number' ? referenceContext.targetHeightMm : null,
          mechanicalNotes:
            typeof referenceContext.mechanicalNotes === 'string'
              ? referenceContext.mechanicalNotes.slice(0, 800)
              : '',
        }
      : null;

    const prompt = `Faça uma auditoria mecânica e de manufaturabilidade HÍBRIDA (geometria matemática + visão computacional) para corte laser do projeto abaixo.
${hasCanvas ? 'A imagem 2D mostra a chapa atual de corte do projeto.' : ''}
${hasRefPhoto ? 'A imagem fotográfica adicional mostra a FOTO DE REFERÊNCIA do projeto pronto montado. Compare as peças da chapa com a foto pronta!' : ''}

Material atual: ${JSON.stringify(material ?? {})}
Máquina atual: ${JSON.stringify(machine ?? {})}
Contexto e ficha do projeto informados pelo usuário (paquímetro, finalidade, dimensões esperadas, peças móveis/carga): ${JSON.stringify(cleanContext ?? {})}
Resumo geométrico do projeto: ${JSON.stringify(projectSummary)}
Alertas determinísticos encontrados pelo motor CAD: ${JSON.stringify(deterministicIssues ?? [])}

Regras obrigatórias:
- Analise encaixes, folgas de kerf, fragilidade estrutural, peças móveis ou peso suportado, ordem de corte e compatibilidade com a espessura real medida no paquímetro (quando informada).
- NUNCA sugira furos ou rasgos menores que a espessura real da madeira; sempre garanta leve folga positiva segura (>= 0.06 mm).
- Se houver foto de referência ou descrição, preencha photoAlignmentSummary e missingOrMismatchAlerts apontando se faltam peças, se sobram peças ou se encaixes não batem.
- Quando apontar um risco em mechanicalRisks, informe o panelLabel exato da peça afetada quando aplicável para destaque em magenta no canvas 2D.
- Retorne JSON estruturado rigoroso conforme o schema.`;

    const inputContent: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
    > = [];

    if (hasCanvas) {
      inputContent.push({
        type: 'image',
        mime_type: 'image/png',
        data: canvasImageBase64,
      });
    }
    if (hasRefPhoto) {
      inputContent.push({
        type: 'image',
        mime_type: safeRefMime,
        data: referencePhotoBase64,
      });
    }
    inputContent.push({ type: 'text', text: prompt });

    const interaction = await createAiInteractionResilient(ai, {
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
              description: 'Análise detalhada da compatibilidade entre espessura real, kerf, furos e encaixes.',
            },
            photoAlignmentSummary: {
              type: 'string',
              description: 'Conferência entre a chapa 2D e a foto/finalidade do projeto pronto.',
            },
            missingOrMismatchAlerts: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  status: {
                    type: 'string',
                    enum: ['ok', 'missing_part', 'extra_part', 'fit_mismatch', 'orientation_warning'],
                  },
                  title: { type: 'string' },
                  detail: { type: 'string' },
                  panelLabel: { type: 'string' },
                },
                required: ['status', 'title', 'detail'],
              },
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
                  panelLabel: {
                    type: 'string',
                    description: 'Nome exato da peça (panel.label) afetada pelo risco, quando aplicável.',
                  },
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
            suggestedCutPasses: { type: 'integer' },
            cutOrderNotes: { type: 'string' },
            slotFitNote: { type: 'string' },
            recommendedClearanceMm: { type: 'number' },
            layerReclassifications: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  pieceIndex: { type: 'integer' },
                  panelLabel: { type: 'string' },
                  targetScope: {
                    type: 'string',
                    enum: ['internal_paths', 'all_paths', 'non_cut_detail', 'open_paths'],
                  },
                  fromRole: { type: 'string', enum: ['cut', 'engrave', 'score', 'any'] },
                  toRole: { type: 'string', enum: ['cut', 'engrave', 'score'] },
                  reason: { type: 'string' },
                },
                required: ['targetScope', 'toRole', 'reason'],
              },
            },
          },
          required: ['verdict', 'summary', 'fitAnalysis', 'mechanicalRisks', 'recommendations'],
        },
      },
    });

    const rawText = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(rawText);
    const numOrUndef = (v: unknown, min: number, max: number): number | undefined => {
      const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
      if (!Number.isFinite(n) || n <= 0) return undefined;
      return Number(Math.max(min, Math.min(max, n)).toFixed(3));
    };
    const passesRaw = numOrUndef(parsed?.suggestedCutPasses, 1, 10);
    const sanitized = {
      verdict:
        parsed?.verdict === 'approved' || parsed?.verdict === 'caution' || parsed?.verdict === 'blocked'
          ? parsed.verdict
          : 'caution',
      summary: typeof parsed?.summary === 'string' ? parsed.summary : 'Auditoria mecânica concluída.',
      fitAnalysis: typeof parsed?.fitAnalysis === 'string' ? parsed.fitAnalysis : '',
      photoAlignmentSummary:
        typeof parsed?.photoAlignmentSummary === 'string' && parsed.photoAlignmentSummary.trim()
          ? parsed.photoAlignmentSummary
          : undefined,
      missingOrMismatchAlerts: Array.isArray(parsed?.missingOrMismatchAlerts)
        ? parsed.missingOrMismatchAlerts.slice(0, 10)
        : undefined,
      mechanicalRisks: Array.isArray(parsed?.mechanicalRisks) ? parsed.mechanicalRisks : [],
      recommendations: Array.isArray(parsed?.recommendations) ? parsed.recommendations : [],
      suggestedKerfMm: numOrUndef(parsed?.suggestedKerfMm, 0.05, 0.5),
      suggestedCutSpeedMmMin: numOrUndef(parsed?.suggestedCutSpeedMmMin, 60, 6000),
      suggestedCutPowerPct: numOrUndef(parsed?.suggestedCutPowerPct, 10, 100),
      suggestedCutPasses: passesRaw ? Math.round(passesRaw) : undefined,
      cutOrderNotes:
        typeof parsed?.cutOrderNotes === 'string' && parsed.cutOrderNotes.trim()
          ? parsed.cutOrderNotes
          : undefined,
      slotFitNote:
        typeof parsed?.slotFitNote === 'string' && parsed.slotFitNote.trim()
          ? parsed.slotFitNote
          : undefined,
      recommendedClearanceMm: numOrUndef(parsed?.recommendedClearanceMm, 0.06, 0.35),
      layerReclassifications: Array.isArray(parsed?.layerReclassifications)
        ? parsed.layerReclassifications
            .filter(
              (r: Record<string, unknown>) =>
                (r?.toRole === 'cut' || r?.toRole === 'engrave' || r?.toRole === 'score') &&
                typeof r?.targetScope === 'string'
            )
            .slice(0, 10)
        : undefined,
    };
    return res.json(sanitized);
  } catch (err) {
    const formatted = formatAiRouteError(err, 'Erro interno na auditoria mecânica IA.');
    console.error('[/api/ai/validate-audit]', err instanceof Error ? err.message : err);
    return res.status(formatted.status).json({ error: formatted.error });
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

// ============================================================================
// High-Capacity User-Scoped Real-Time Station Relay (/api/live/*)
// Offloads high-frequency webcam frames (up to 550KB), full G-Code (up to 1.2MB),
// and 1Hz cutting telemetry from Firestore — cutting Firestore quota usage by >95%
// ============================================================================

interface UserLiveFeedRecord {
  stationId: string;
  ownerId: string;
  stationName: string;
  cameraActive: boolean;
  frameDataUrl?: string;
  cameraCommand: 'none' | 'start' | 'stop' | 'snapshot';
  machineConnected: boolean;
  machineStatus: 'Idle' | 'Run' | 'Hold' | 'Home' | 'Alarm' | 'Check' | 'Offline';
  laserPowerWatts: number;
  wposX: number;
  wposY: number;
  wposZ: number;
  liveSpindleS: number;
  jobRunning: boolean;
  jobPaused: boolean;
  jobLineCurrent: number;
  jobLineTotal: number;
  activeLineIndex?: number;
  activeLineText?: string;
  progressPct: number;
  projectName: string;
  materialName: string;
  machineName: string;
  sheetWidthMm: number;
  sheetHeightMm: number;
  simGcodeCompact?: string;
  createdAt: string;
  updatedAt: string;
  lastActivityMs: number;
}

interface SseTicketRecord {
  uid: string;
  clientStationId: string;
  role: 'desktop' | 'mobile';
  expiresAtMs: number;
}

interface LiveSseClient {
  res: express.Response;
  uid: string;
  clientStationId: string;
  role: 'desktop' | 'mobile';
}

const VALID_STATION_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_MACHINE_STATUSES = new Set(['Idle', 'Run', 'Hold', 'Home', 'Alarm', 'Check', 'Offline']);
const VALID_CAM_COMMANDS = new Set(['none', 'start', 'stop', 'snapshot']);
const MAX_RELAY_FRAME_BYTES = 550_000;
const MAX_RELAY_GCODE_BYTES = 1_200_000;
const MAX_STATIONS_PER_USER = 20;
const RELAY_STATION_TTL_MS = 30 * 60 * 1000;
const SSE_TICKET_TTL_MS = 60 * 1000;

const userLiveFeeds = new Map<string, Map<string, UserLiveFeedRecord>>();
const userLiveSseListeners = new Map<string, Set<LiveSseClient>>();
const liveSseTickets = new Map<string, SseTicketRecord>();

function countRemoteViewersForStation(uid: string, stationId: string): number {
  const listeners = userLiveSseListeners.get(uid);
  if (!listeners || listeners.size === 0) return 0;
  let count = 0;
  for (const client of listeners) {
    // Any mobile viewer OR any other desktop station watching counts as a remote viewer
    if (client.role === 'mobile' || (client.clientStationId && client.clientStationId !== stationId)) {
      count += 1;
    }
  }
  return count;
}

function broadcastViewerCounts(uid: string) {
  const listeners = userLiveSseListeners.get(uid);
  if (!listeners || listeners.size === 0) return;
  for (const client of listeners) {
    const remoteViewers = countRemoteViewersForStation(uid, client.clientStationId);
    const payload = JSON.stringify({
      remoteViewerCount: remoteViewers,
      totalClients: listeners.size,
    });
    try {
      client.res.write(`event: viewers\ndata: ${payload}\n\n`);
    } catch {
      listeners.delete(client);
    }
  }
}

function serializeUserFeeds(uid: string): Array<Omit<UserLiveFeedRecord, 'lastActivityMs'>> {
  const map = userLiveFeeds.get(uid);
  if (!map) return [];
  const out: Array<Omit<UserLiveFeedRecord, 'lastActivityMs'>> = [];
  for (const rec of map.values()) {
    const { lastActivityMs: _ignored, ...clean } = rec;
    out.push(clean);
  }
  out.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  return out;
}

function broadcastUserLiveFeeds(uid: string) {
  const listeners = userLiveSseListeners.get(uid);
  if (!listeners || listeners.size === 0) return;
  const payload = JSON.stringify({ feeds: serializeUserFeeds(uid) });
  const chunk = `event: feeds\ndata: ${payload}\n\n`;
  for (const client of listeners) {
    try {
      client.res.write(chunk);
    } catch {
      listeners.delete(client);
    }
  }
}

function clampFinite(val: unknown, min: number, max: number, fallback: number, decimals = 2): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.max(min, Math.min(max, n));
  const f = Math.pow(10, decimals);
  return Math.round(clamped * f) / f;
}

setInterval(() => {
  const now = Date.now();
  for (const [ticket, info] of liveSseTickets.entries()) {
    if (now > info.expiresAtMs) liveSseTickets.delete(ticket);
  }
  for (const [uid, map] of userLiveFeeds.entries()) {
    let changed = false;
    for (const [stationId, rec] of map.entries()) {
      if (now - rec.lastActivityMs > RELAY_STATION_TTL_MS) {
        map.delete(stationId);
        changed = true;
      }
    }
    if (map.size === 0) {
      userLiveFeeds.delete(uid);
    }
    if (changed) {
      broadcastUserLiveFeeds(uid);
    }
  }
}, 60_000).unref();

app.post('/api/live/ticket', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const uid = req.uid!;
  const rawStationId = typeof req.body?.clientStationId === 'string' ? req.body.clientStationId : '';
  const clientStationId = VALID_STATION_ID_REGEX.test(rawStationId) ? rawStationId : '';
  const role: 'desktop' | 'mobile' = req.body?.role === 'mobile' ? 'mobile' : 'desktop';
  const ticket = crypto.randomBytes(24).toString('hex');
  liveSseTickets.set(ticket, {
    uid,
    clientStationId,
    role,
    expiresAtMs: Date.now() + SSE_TICKET_TTL_MS,
  });
  return res.json({ ticket });
});

app.get('/api/live/stations', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const uid = req.uid!;
  return res.json({ feeds: serializeUserFeeds(uid) });
});

app.get('/api/live/stream', (req, res) => {
  const ticket = String(req.query.ticket ?? '');
  if (!/^[a-f0-9]{48}$/.test(ticket)) {
    return res.status(401).json({ error: 'Ticket de stream inválido.' });
  }
  const info = liveSseTickets.get(ticket);
  if (!info || Date.now() > info.expiresAtMs) {
    liveSseTickets.delete(ticket);
    return res.status(401).json({ error: 'Ticket de stream expirado.' });
  }
  liveSseTickets.delete(ticket);
  const uid = info.uid;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let listeners = userLiveSseListeners.get(uid);
  if (!listeners) {
    listeners = new Set();
    userLiveSseListeners.set(uid, listeners);
  }
  const client: LiveSseClient = {
    res,
    uid,
    clientStationId: info.clientStationId,
    role: info.role,
  };
  listeners.add(client);

  const initialPayload = JSON.stringify({ feeds: serializeUserFeeds(uid) });
  res.write(`event: feeds\ndata: ${initialPayload}\n\n`);
  broadcastViewerCounts(uid);

  const keepAlive = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch {
      clearInterval(keepAlive);
      listeners?.delete(client);
      broadcastViewerCounts(uid);
    }
  }, 20_000);

  req.on('close', () => {
    clearInterval(keepAlive);
    listeners?.delete(client);
    if (listeners && listeners.size === 0) {
      userLiveSseListeners.delete(uid);
    } else {
      broadcastViewerCounts(uid);
    }
  });
});

app.post('/api/live/station/:stationId', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const uid = req.uid!;
  const stationId = String(req.params.stationId ?? '');
  if (!VALID_STATION_ID_REGEX.test(stationId)) {
    return res.status(400).json({ error: 'ID de estação inválido.' });
  }

  const body = req.body ?? {};
  let userMap = userLiveFeeds.get(uid);
  if (!userMap) {
    userMap = new Map();
    userLiveFeeds.set(uid, userMap);
  }

  const existing = userMap.get(stationId);
  if (!existing && userMap.size >= MAX_STATIONS_PER_USER) {
    // Evict oldest station for this user
    let oldestId: string | null = null;
    let oldestMs = Infinity;
    for (const [id, rec] of userMap.entries()) {
      if (rec.lastActivityMs < oldestMs) {
        oldestMs = rec.lastActivityMs;
        oldestId = id;
      }
    }
    if (oldestId) userMap.delete(oldestId);
  }

  let frameDataUrl = existing?.frameDataUrl;
  if (body.frameDataUrl === null) {
    frameDataUrl = undefined;
  } else if (typeof body.frameDataUrl === 'string' && body.frameDataUrl.length > 0) {
    if (body.frameDataUrl.length <= MAX_RELAY_FRAME_BYTES && VALID_FRAME_REGEX.test(body.frameDataUrl)) {
      frameDataUrl = body.frameDataUrl;
    }
  }

  let simGcodeCompact = existing?.simGcodeCompact;
  if (typeof body.simGcodeCompact === 'string' && body.simGcodeCompact.length <= MAX_RELAY_GCODE_BYTES) {
    simGcodeCompact = body.simGcodeCompact;
  }

  const rawStatus = typeof body.machineStatus === 'string' ? body.machineStatus : '';
  const machineStatus = (
    VALID_MACHINE_STATUSES.has(rawStatus) ? rawStatus : existing?.machineStatus ?? 'Offline'
  ) as UserLiveFeedRecord['machineStatus'];

  const activeLineIndex =
    body.activeLineIndex !== undefined && Number.isFinite(Number(body.activeLineIndex))
      ? Math.max(-1, Math.min(500000, Math.round(Number(body.activeLineIndex))))
      : existing?.activeLineIndex;

  const activeLineText =
    typeof body.activeLineText === 'string'
      ? body.activeLineText.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 160)
      : existing?.activeLineText;

  const nowIso = new Date().toISOString();
  const nextRecord: UserLiveFeedRecord = {
    stationId,
    ownerId: uid,
    stationName: sanitizeLabel(body.stationName, existing?.stationName ?? 'Estação Laser', 80),
    cameraActive:
      typeof body.cameraActive === 'boolean' ? body.cameraActive : existing?.cameraActive ?? false,
    frameDataUrl,
    cameraCommand: body.clearCameraCommand ? 'none' : existing?.cameraCommand ?? 'none',
    machineConnected:
      typeof body.machineConnected === 'boolean'
        ? body.machineConnected
        : existing?.machineConnected ?? false,
    machineStatus,
    laserPowerWatts: clampFinite(body.laserPowerWatts, 0, 1000, existing?.laserPowerWatts ?? 20, 1),
    wposX: clampFinite(body.wposX, -10000, 10000, existing?.wposX ?? 0, 2),
    wposY: clampFinite(body.wposY, -10000, 10000, existing?.wposY ?? 0, 2),
    wposZ: clampFinite(body.wposZ, -1000, 1000, existing?.wposZ ?? 0, 2),
    liveSpindleS: clampFinite(body.liveSpindleS, 0, 100000, existing?.liveSpindleS ?? 0, 0),
    jobRunning: typeof body.jobRunning === 'boolean' ? body.jobRunning : existing?.jobRunning ?? false,
    jobPaused: typeof body.jobPaused === 'boolean' ? body.jobPaused : existing?.jobPaused ?? false,
    jobLineCurrent: clampFinite(body.jobLineCurrent, 0, 500000, existing?.jobLineCurrent ?? 0, 0),
    jobLineTotal: clampFinite(body.jobLineTotal, 0, 500000, existing?.jobLineTotal ?? 0, 0),
    activeLineIndex,
    activeLineText,
    progressPct: clampFinite(body.progressPct, 0, 100, existing?.progressPct ?? 0, 1),
    projectName: sanitizeLabel(body.projectName, existing?.projectName ?? 'Projeto Laser', 120),
    materialName: sanitizeLabel(body.materialName, existing?.materialName ?? 'MDF 3mm', 80),
    machineName: sanitizeLabel(body.machineName, existing?.machineName ?? 'Laser GRBL', 100),
    sheetWidthMm: clampFinite(body.sheetWidthMm, 10, 5000, existing?.sheetWidthMm ?? 400, 1),
    sheetHeightMm: clampFinite(body.sheetHeightMm, 10, 5000, existing?.sheetHeightMm ?? 400, 1),
    simGcodeCompact,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
    lastActivityMs: Date.now(),
  };

  userMap.set(stationId, nextRecord);
  broadcastUserLiveFeeds(uid);
  const remoteViewerCount = countRemoteViewersForStation(uid, stationId);
  return res.json({ ok: true, remoteViewerCount });
});

app.post('/api/live/station/:stationId/command', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const uid = req.uid!;
  const stationId = String(req.params.stationId ?? '');
  if (!VALID_STATION_ID_REGEX.test(stationId)) {
    return res.status(400).json({ error: 'ID de estação inválido.' });
  }
  const cmd = String(req.body?.cameraCommand ?? '');
  if (!VALID_CAM_COMMANDS.has(cmd)) {
    return res.status(400).json({ error: 'Comando de câmera inválido.' });
  }
  let userMap = userLiveFeeds.get(uid);
  if (!userMap) {
    userMap = new Map();
    userLiveFeeds.set(uid, userMap);
  }
  const nowIso = new Date().toISOString();
  const existing = userMap.get(stationId);
  const next: UserLiveFeedRecord = existing
    ? {
        ...existing,
        cameraCommand: cmd as UserLiveFeedRecord['cameraCommand'],
        updatedAt: nowIso,
        lastActivityMs: Date.now(),
      }
    : {
        stationId,
        ownerId: uid,
        stationName: 'Estação Laser',
        cameraActive: false,
        cameraCommand: cmd as UserLiveFeedRecord['cameraCommand'],
        machineConnected: false,
        machineStatus: 'Offline',
        laserPowerWatts: 20,
        wposX: 0,
        wposY: 0,
        wposZ: 0,
        liveSpindleS: 0,
        jobRunning: false,
        jobPaused: false,
        jobLineCurrent: 0,
        jobLineTotal: 0,
        progressPct: 0,
        projectName: 'Projeto Laser',
        materialName: 'MDF 3mm',
        machineName: 'Laser GRBL',
        sheetWidthMm: 400,
        sheetHeightMm: 400,
        createdAt: nowIso,
        updatedAt: nowIso,
        lastActivityMs: Date.now(),
      };
  userMap.set(stationId, next);
  broadcastUserLiveFeeds(uid);
  return res.json({ ok: true });
});

app.delete('/api/live/station/:stationId', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const uid = req.uid!;
  const stationId = String(req.params.stationId ?? '');
  if (!VALID_STATION_ID_REGEX.test(stationId)) {
    return res.status(400).json({ error: 'ID de estação inválido.' });
  }
  const userMap = userLiveFeeds.get(uid);
  if (userMap && userMap.delete(stationId)) {
    broadcastUserLiveFeeds(uid);
  }
  return res.json({ ok: true });
});

// ============================================================================
// True Lock-Screen Web Push Notifications (/api/push/* via VAPID + APNs/FCM)
// ============================================================================

interface StoredPushSub {
  subscription: {
    endpoint: string;
    keys: {
      p256dh: string;
      auth: string;
    };
  };
  deviceLabel: string;
  updatedAt: string;
}

const ALLOWED_PUSH_HOST_PATTERNS: RegExp[] = [
  /^[a-z0-9.-]+\.push\.apple\.com$/i,
  /^fcm\.googleapis\.com$/i,
  /^android\.googleapis\.com$/i,
  /^[a-z0-9.-]+\.notify\.windows\.com$/i,
  /^updates\.push\.services\.mozilla\.com$/i,
  /^[a-z0-9.-]+\.push\.services\.mozilla\.com$/i,
  /^[a-z0-9.-]+\.push\.samsungosp\.com$/i,
];

const VALID_B64URL_KEY = /^[A-Za-z0-9\-_=]{16,256}$/;
const MAX_PUSH_SUBS_PER_USER = 12;
const userPushSubscriptions = new Map<string, Map<string, StoredPushSub>>();

function isAllowedPushEndpoint(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || rawUrl.length < 20 || rawUrl.length > 2048) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_PUSH_HOST_PATTERNS.some((re) => re.test(host));
  } catch {
    return false;
  }
}

async function dispatchWebPushToUser(
  uid: string,
  payload: { title: string; body: string; tag: string; url: string; type: string }
): Promise<{ sent: number; total: number }> {
  const map = userPushSubscriptions.get(uid);
  if (!map || map.size === 0) return { sent: 0, total: 0 };

  const jsonPayload = JSON.stringify(payload);
  let sent = 0;
  const entries = Array.from(map.entries());

  await Promise.all(
    entries.map(async ([endpoint, record]) => {
      try {
        await webpush.sendNotification(record.subscription, jsonPayload, {
          TTL: 3600,
          urgency: payload.type === 'alarm' ? 'high' : 'normal',
        });
        sent += 1;
      } catch (err: unknown) {
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          map.delete(endpoint);
        }
      }
    })
  );

  return { sent, total: entries.length };
}

app.get('/api/push/public-key', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const uid = req.uid!;
  const count = userPushSubscriptions.get(uid)?.size ?? 0;
  return res.json({
    publicKey: vapidKeys.publicKey,
    subscribedCount: count,
  });
});

app.post('/api/push/subscribe', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const uid = req.uid!;
  const sub = req.body?.subscription;
  const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint : '';
  const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh : '';
  const authKey = typeof sub?.keys?.auth === 'string' ? sub.keys.auth : '';

  if (!isAllowedPushEndpoint(endpoint)) {
    return res.status(400).json({ error: 'Endpoint de notificação Push inválido ou não suportado.' });
  }
  if (!VALID_B64URL_KEY.test(p256dh) || !VALID_B64URL_KEY.test(authKey)) {
    return res.status(400).json({ error: 'Chaves de criptografia Web Push inválidas.' });
  }

  let map = userPushSubscriptions.get(uid);
  if (!map) {
    map = new Map();
    userPushSubscriptions.set(uid, map);
  }
  if (!map.has(endpoint) && map.size >= MAX_PUSH_SUBS_PER_USER) {
    const firstKey = map.keys().next().value;
    if (firstKey) map.delete(firstKey);
  }

  map.set(endpoint, {
    subscription: {
      endpoint,
      keys: { p256dh, auth: authKey },
    },
    deviceLabel: sanitizeLabel(req.body?.deviceLabel, 'Dispositivo Cut And Grave', 60),
    updatedAt: new Date().toISOString(),
  });

  return res.json({ ok: true, subscribedCount: map.size });
});

app.post('/api/push/unsubscribe', requireFirebaseAuth, (req: AuthedRequest, res) => {
  const uid = req.uid!;
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : '';
  const map = userPushSubscriptions.get(uid);
  if (map && endpoint) {
    map.delete(endpoint);
  }
  return res.json({ ok: true, subscribedCount: map?.size ?? 0 });
});

app.post('/api/push/notify', requireFirebaseAuth, async (req: AuthedRequest, res) => {
  const uid = req.uid!;
  const body = req.body ?? {};
  const title = sanitizeLabel(body.title, 'Corte Finalizado · Cut And Grave', 100);
  const msg = sanitizeLabel(body.body, 'Seu corte laser foi concluído com segurança.', 260);
  const tag = sanitizeLabel(body.tag, `cag-${Date.now()}`, 80);
  const type =
    body.type === 'alarm' || body.type === 'cancelled' || body.type === 'test'
      ? body.type
      : 'completed';
  const rawUrl = typeof body.url === 'string' && body.url.startsWith('/') ? body.url.slice(0, 120) : '/?iphone=1';

  const result = await dispatchWebPushToUser(uid, {
    title,
    body: msg,
    tag,
    url: rawUrl,
    type,
  });
  return res.json({ ok: true, ...result });
});

app.post('/api/push/test', requireFirebaseAuth, async (req: AuthedRequest, res) => {
  const uid = req.uid!;
  const result = await dispatchWebPushToUser(uid, {
    title: 'Push Ativo · Cut And Grave',
    body: 'Teste concluído! Você será avisado mesmo com a tela do celular bloqueada ao finalizar cada corte.',
    tag: `cag-test-${Date.now()}`,
    url: '/?iphone=1',
    type: 'test',
  });
  if (result.total === 0) {
    return res.status(400).json({
      ok: false,
      sent: 0,
      total: 0,
      error: 'Nenhum dispositivo registrado para Push. Toque em "Ativar Push" primeiro.',
    });
  }
  return res.json({ ok: true, ...result });
});

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    app: 'Cut And Grave',
    activeStreams: liveMonitorSessions.size,
    activeRelayUsers: userLiveFeeds.size,
  });
});

function getLatestMtimeMs(targetPath: string): number {
  let latest = 0;
  try {
    const stat = fs.statSync(targetPath);
    if (stat.isFile()) return stat.mtimeMs;
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
        const full = path.join(targetPath, entry.name);
        if (entry.isDirectory()) {
          latest = Math.max(latest, getLatestMtimeMs(full));
        } else if (entry.isFile()) {
          latest = Math.max(latest, fs.statSync(full).mtimeMs);
        }
      }
    }
  } catch {
    // ignore missing paths
  }
  return latest;
}

function isFreshDistBuildAvailable(distPath: string): boolean {
  const distIndex = path.join(distPath, 'index.html');
  if (!fs.existsSync(distIndex)) return false;
  try {
    const distMtime = fs.statSync(distIndex).mtimeMs;
    const srcMtime = Math.max(
      getLatestMtimeMs(path.resolve(__dirname, 'src')),
      getLatestMtimeMs(path.resolve(__dirname, 'index.html'))
    );
    return distMtime >= srcMtime - 2000;
  } catch {
    return false;
  }
}

async function startServer() {
  const httpServer = http.createServer(app);
  const distPath = path.resolve(__dirname, 'dist');
  const hmrDisabled = process.env.DISABLE_HMR === 'true';
  const serveBuiltDist =
    process.env.NODE_ENV === 'production' || (hmrDisabled && isFreshDistBuildAvailable(distPath));

  if (!serveBuiltDist) {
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
    app.use(
      express.static(distPath, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.includes(`${path.sep}assets${path.sep}`) && !filePath.includes('aistudio')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Cut And Grave server listening on http://0.0.0.0:${PORT} (${serveBuiltDist ? 'bundled-dist' : 'vite-dev'})`
    );
  });
}

startServer();
