import React, { useRef, useState } from 'react';
import { ImagePlus, Loader2, Send, Wrench, X } from 'lucide-react';
import { CadPanel, MachineProfile, MaterialPreset, ParametricBoxSpec } from '../types/cad';
import { parseSvgToPanels } from '../engine/cadParsers';

interface CopilotAction {
  boxSpec?: Partial<ParametricBoxSpec>;
  svgSnippet?: string;
  recommendedParams?: {
    kerfMm: number;
    cutSpeedMmMin: number;
    cutPowerPct: number;
    cutPasses?: number;
    zStepMm?: number;
  };
  actionSummary?: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  imagePreview?: string;
  action?: CopilotAction;
}

interface CopilotPanelProps {
  material: MaterialPreset;
  machine: MachineProfile;
  boxSpec: ParametricBoxSpec;
  onApplyBoxSpec: (partial: Partial<ParametricBoxSpec>) => void;
  onApplySvgPanels: (panels: CadPanel[], name: string, svg: string) => void;
  onApplyRecommendedParams: (params: NonNullable<CopilotAction['recommendedParams']>) => void;
}

const STARTER_PROMPTS = [
  'Crie um organizador de mesa em MDF 3mm (180×110×65 mm) com 2 divisórias e tampa aberta',
  'Gere um chaveiro geométrico em SVG com furo de 4mm e gravação central para MDF 3mm',
  'Como ajustar Z-Step e potência na TTC 450 Pro + TC20 20W para cortar compensado 6mm sem carbonizar?',
  'Projete uma caixa fechada com tampa deslizante (150×100×50 mm) e encaixe press-fit',
];

export const CopilotPanel: React.FC<CopilotPanelProps> = ({
  material,
  machine,
  boxSpec,
  onApplyBoxSpec,
  onApplySvgPanels,
  onApplyRecommendedParams,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: `Sou o engenheiro CAD/CAM do Cut And Grave. Já estou calibrado para sua ${machine.name} (${machine.bedWidthMm}×${machine.bedHeightMm} mm, foco ${machine.focalLengthMm} mm) usando ${material.name}. Descreva o projeto que deseja criar do zero ou envie uma foto/esboço.`,
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [attachedImg, setAttachedImg] = useState<{ base64: string; mime: string; url: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const [, b64] = reader.result.split(',');
        setAttachedImg({ base64: b64 || '', mime: file.type || 'image/png', url: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const sendMessage = async (textOverride?: string) => {
    const prompt = (textOverride ?? input).trim();
    if (!prompt || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: prompt,
      imagePreview: attachedImg?.url,
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!textOverride) setInput('');
    const imgToSend = attachedImg;
    setAttachedImg(null);
    setLoading(true);

    try {
      const resp = await fetch('/api/ai/copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          history: messages.map((m) => ({ role: m.role, text: m.text })),
          context: {
            machine: {
              name: machine.name,
              bed: `${machine.bedWidthMm}x${machine.bedHeightMm}x${machine.zTravelMm}mm`,
              laserWatts: machine.laserPowerWatts,
              spotSizeMm: machine.spotSizeMm,
              focalLengthMm: machine.focalLengthMm,
            },
            material: {
              name: material.name,
              thicknessMm: material.thicknessMm,
              kerfMm: material.kerfMm,
              cutSpeedMmMin: material.cutSpeedMmMin,
              cutPowerPct: material.cutPowerPct,
            },
            currentBox: boxSpec,
          },
          imageBase64: imgToSend?.base64,
          imageMimeType: imgToSend?.mime,
        }),
      });

      const rawText = await resp.text();
      let data: Record<string, any> = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        data = {};
      }
      if (resp.status === 429) {
        throw new Error(
          'Muitas requisições simultâneas no servidor. Aguarde alguns segundos e tente novamente.'
        );
      }
      if (!resp.ok) {
        throw new Error(data.error || 'Falha ao consultar o Co-Piloto IA.');
      }

      const action: CopilotAction | undefined =
        data.boxSpec || data.svgSnippet || data.recommendedParams
          ? {
              boxSpec: data.boxSpec,
              svgSnippet: data.svgSnippet,
              recommendedParams: data.recommendedParams,
              actionSummary: data.actionSummary,
            }
          : undefined;

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.reply || 'Projeto processado.',
          action,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: `Erro: ${err instanceof Error ? err.message : 'Não foi possível contactar o servidor IA.'}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-full text-xs">
      <div className="p-3 border-b border-hairline">
        <h3 className="font-display font-semibold text-sm">Co-Piloto de Engenharia IA</h3>
        <p className="text-[11px] text-muted mt-0.5">
          Crie caixas paramétricas, vetores SVG ou calibre parâmetros para a {machine.moduleName}.
        </p>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`p-2.5 rounded-lg border ${
              msg.role === 'user'
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] ml-4'
                : 'border-hairline surface-elevated mr-2'
            }`}
          >
            {msg.imagePreview && (
              <img
                src={msg.imagePreview}
                alt="Referência anexada"
                className="max-h-28 rounded mb-2 border border-hairline"
              />
            )}
            <div className="whitespace-pre-wrap leading-relaxed text-[var(--text-primary)]">{msg.text}</div>

            {msg.action && (
              <div className="mt-2.5 pt-2 border-t border-hairline flex flex-col gap-1.5">
                {msg.action.boxSpec && (
                  <button
                    type="button"
                    onClick={() => onApplyBoxSpec(msg.action!.boxSpec!)}
                    className="w-full py-1.5 px-2.5 rounded btn-accent font-medium text-[11px] flex items-center justify-center gap-1.5"
                  >
                    <Wrench className="w-3 h-3" />
                    Aplicar Caixa no Canvas ({msg.action.boxSpec.widthMm}×{msg.action.boxSpec.depthMm}×
                    {msg.action.boxSpec.heightMm} mm)
                  </button>
                )}
                {msg.action.svgSnippet && msg.action.svgSnippet.includes('<svg') && (
                  <button
                    type="button"
                    onClick={() => {
                      const svg = msg.action!.svgSnippet!;
                      const panels = parseSvgToPanels(svg, 'Projeto Gerado por IA');
                      if (panels.length > 0) {
                        onApplySvgPanels(panels, 'Projeto Gerado por IA', svg);
                      }
                    }}
                    className="w-full py-1.5 px-2.5 rounded btn-accent font-medium text-[11px] flex items-center justify-center gap-1.5"
                  >
                    <Wrench className="w-3 h-3" />
                    Carregar SVG Gerado na Mesa 2D/3D
                  </button>
                )}
                {msg.action.recommendedParams && (
                  <button
                    type="button"
                    onClick={() => onApplyRecommendedParams(msg.action!.recommendedParams!)}
                    className="w-full py-1.5 px-2.5 rounded border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent-soft)] font-medium text-[11px]"
                  >
                    Aplicar Parâmetros (Kerf {msg.action.recommendedParams.kerfMm}mm ·{' '}
                    {msg.action.recommendedParams.cutSpeedMmMin}mm/min ·{' '}
                    {msg.action.recommendedParams.cutPowerPct}%)
                  </button>
                )}
              </div>
            )}
          </div>
        ))}

        {messages.length === 1 && (
          <div className="space-y-1.5 pt-1">
            <div className="text-[11px] text-subtle">Sugestões rápidas:</div>
            {STARTER_PROMPTS.map((sp, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => void sendMessage(sp)}
                className="w-full text-left p-2 rounded-md border border-hairline hover:border-[var(--accent)] text-[11px] text-muted hover:text-[var(--text-primary)] transition-colors"
              >
                {sp}
              </button>
            ))}
          </div>
        )}

        {loading && (
          <div className="flex items-center gap-2 text-muted p-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
            Calculando projeto e parâmetros laser...
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="p-2.5 border-t border-hairline space-y-2">
        {attachedImg && (
          <div className="flex items-center justify-between px-2 py-1 rounded surface-elevated border border-hairline">
            <span className="text-[11px] text-muted truncate">Imagem anexada para análise</span>
            <button type="button" onClick={() => setAttachedImg(null)} className="text-muted hover:text-[var(--danger)]">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        <input ref={fileRef} type="file" accept="image/*" onChange={handleImagePick} className="hidden" />
        <div className="flex items-end gap-1.5">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="p-2 rounded-md border border-hairline text-muted hover:text-[var(--text-primary)]"
            title="Anexar foto ou rascunho"
          >
            <ImagePlus className="w-4 h-4" />
          </button>
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage();
              }
            }}
            placeholder="Descreva o projeto, medida ou dúvida GRBL..."
            className="flex-1 px-2.5 py-1.5 rounded-md border border-hairline surface-elevated text-xs resize-none focus:outline-none focus:border-[var(--accent)]"
          />
          <button
            type="button"
            disabled={loading || !input.trim()}
            onClick={() => void sendMessage()}
            className="p-2 rounded-md btn-accent disabled:opacity-40"
            title="Enviar"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
