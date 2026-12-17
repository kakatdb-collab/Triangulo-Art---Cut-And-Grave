import React, { useMemo, useState } from 'react';
import {
  Calculator,
  FileDown,
  Receipt,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  CostAndTimeMetrics,
  MachineProfile,
  MaterialPreset,
  SheetConfig,
} from '../types/cad';
import {
  ClientQuoteInput,
  calculateClientQuote,
  downloadClientQuotePdf,
} from '../engine/quotePdfGenerator';

interface QuoteModalProps {
  open: boolean;
  projectName: string;
  material: MaterialPreset;
  machine: MachineProfile;
  sheet: SheetConfig;
  metrics: CostAndTimeMetrics;
  onClose: () => void;
}

const STUDIO_STORAGE_KEY = 'cutandgrave_quote_studio_v1';

function loadStudioDefaults(): { studioName: string; studioContact: string; hourlyRate: number; marginPct: number } {
  try {
    const raw = localStorage.getItem(STUDIO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        studioName: typeof parsed.studioName === 'string' ? parsed.studioName : 'Minha Oficina Laser',
        studioContact: typeof parsed.studioContact === 'string' ? parsed.studioContact : 'WhatsApp / Instagram · Corte & Gravação Laser',
        hourlyRate: typeof parsed.hourlyRate === 'number' ? parsed.hourlyRate : 65,
        marginPct: typeof parsed.marginPct === 'number' ? parsed.marginPct : 80,
      };
    }
  } catch {
    // ignore
  }
  return {
    studioName: 'Minha Oficina Laser',
    studioContact: 'WhatsApp / Instagram · Corte & Gravação Laser',
    hourlyRate: 65,
    marginPct: 80,
  };
}

function formatBRL(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export const QuoteModal: React.FC<QuoteModalProps> = ({
  open,
  projectName,
  material,
  machine,
  sheet,
  metrics,
  onClose,
}) => {
  const defaults = useMemo(() => loadStudioDefaults(), []);
  const [quoteNumber] = useState(
    () => `ORC-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(Math.floor(100 + Math.random() * 899))}`
  );
  const [studioName, setStudioName] = useState(defaults.studioName);
  const [studioContact, setStudioContact] = useState(defaults.studioContact);
  const [clientName, setClientName] = useState('');
  const [clientContact, setClientContact] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [materialPricePerM2, setMaterialPricePerM2] = useState(material.sheetCostPerM2);
  const [machineHourlyRateBRL, setMachineHourlyRateBRL] = useState(defaults.hourlyRate);
  const [setupDesignFeeBRL, setSetupDesignFeeBRL] = useState(15);
  const [extrasCostBRL, setExtrasCostBRL] = useState(0);
  const [wasteFactorPct, setWasteFactorPct] = useState(15);
  const [profitMarginPct, setProfitMarginPct] = useState(defaults.marginPct);
  const [discountPct, setDiscountPct] = useState(0);
  const [validityDays, setValidityDays] = useState(7);
  const [deliveryLeadTime, setDeliveryLeadTime] = useState('3 dias úteis');
  const [notes, setNotes] = useState(
    '• Pagamento: 50% na aprovação e 50% na retirada/entrega (PIX ou cartão).\n• Produção iniciada após aprovação das medidas e arte final.'
  );

  // Keep material price synced if user switches material before opening
  React.useEffect(() => {
    if (open) {
      setMaterialPricePerM2(material.sheetCostPerM2);
    }
  }, [open, material.id, material.sheetCostPerM2]);

  const quoteInput: ClientQuoteInput = useMemo(
    () => ({
      quoteNumber,
      studioName,
      studioContact,
      clientName,
      clientContact,
      projectName,
      material,
      machine,
      sheet,
      metrics,
      quantity,
      materialPricePerM2,
      machineHourlyRateBRL,
      setupDesignFeeBRL,
      extrasCostBRL,
      wasteFactorPct,
      profitMarginPct,
      discountPct,
      validityDays,
      deliveryLeadTime,
      notes,
    }),
    [
      quoteNumber,
      studioName,
      studioContact,
      clientName,
      clientContact,
      projectName,
      material,
      machine,
      sheet,
      metrics,
      quantity,
      materialPricePerM2,
      machineHourlyRateBRL,
      setupDesignFeeBRL,
      extrasCostBRL,
      wasteFactorPct,
      profitMarginPct,
      discountPct,
      validityDays,
      deliveryLeadTime,
      notes,
    ]
  );

  const calc = useMemo(() => calculateClientQuote(quoteInput), [quoteInput]);

  if (!open) return null;

  const handleDownloadPdf = () => {
    try {
      localStorage.setItem(
        STUDIO_STORAGE_KEY,
        JSON.stringify({
          studioName,
          studioContact,
          hourlyRate: machineHourlyRateBRL,
          marginPct: profitMarginPct,
        })
      );
    } catch {
      // ignore
    }
    downloadClientQuotePdf(quoteInput);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-4xl max-h-[90vh] rounded-xl border border-hairline surface-panel shadow-2xl flex flex-col overflow-hidden text-xs">
        {/* Header */}
        <div className="px-4 py-3 border-b border-hairline flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Receipt className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display font-semibold text-sm truncate">
                Gerador de Orçamento Comercial em PDF
              </h2>
              <p className="text-[11px] text-muted truncate">
                {projectName} · {material.name} ({material.thicknessMm} mm) · Aproveitamento da chapa:{' '}
                <strong className="text-emerald-400">{metrics.sheetUtilizationPct.toFixed(0)}%</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-white/10 text-muted"
            aria-label="Fechar gerador de orçamento"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-5 gap-4">
          {/* Left Form (3 cols) */}
          <div className="lg:col-span-3 space-y-3">
            {/* Studio & Client */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[10.5px] text-muted">Sua Oficina / Empresa</span>
                <input
                  type="text"
                  value={studioName}
                  onChange={(e) => setStudioName(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10.5px] text-muted">Seu Contato (WhatsApp / Site)</span>
                <input
                  type="text"
                  value={studioContact}
                  onChange={(e) => setStudioContact(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10.5px] text-muted">Nome do Cliente</span>
                <input
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="Ex: Maria Silva / Loja Exemplo"
                  className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10.5px] text-muted">Contato do Cliente</span>
                <input
                  type="text"
                  value={clientContact}
                  onChange={(e) => setClientContact(e.target.value)}
                  placeholder="WhatsApp ou e-mail"
                  className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated"
                />
              </label>
            </div>

            {/* Pricing Engine Controls */}
            <div className="p-3 rounded-lg border border-hairline surface-elevated space-y-2.5">
              <div className="flex items-center gap-1.5 font-semibold text-[11px] text-[var(--accent)]">
                <Calculator className="w-3.5 h-3.5" />
                Formação de Preço (Material + Hora-Laser + Margem)
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 font-mono tabular-nums">
                <label className="space-y-1">
                  <span className="font-sans text-[10px] text-muted">Quantidade (un.)</span>
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    value={quantity}
                    onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-2 py-1.5 rounded border border-hairline surface-panel text-right"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-sans text-[10px] text-muted">Material (R$/m²)</span>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={materialPricePerM2}
                    onChange={(e) => setMaterialPricePerM2(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-2 py-1.5 rounded border border-hairline surface-panel text-right"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-sans text-[10px] text-muted">Hora-Laser (R$/h)</span>
                  <input
                    type="number"
                    min={0}
                    step={5}
                    value={machineHourlyRateBRL}
                    onChange={(e) => setMachineHourlyRateBRL(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-2 py-1.5 rounded border border-hairline surface-panel text-right"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-sans text-[10px] text-muted">Setup / Arte (R$ lote)</span>
                  <input
                    type="number"
                    min={0}
                    step={5}
                    value={setupDesignFeeBRL}
                    onChange={(e) => setSetupDesignFeeBRL(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-2 py-1.5 rounded border border-hairline surface-panel text-right"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-sans text-[10px] text-muted">Insumos / Acab. (R$/un)</span>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={extrasCostBRL}
                    onChange={(e) => setExtrasCostBRL(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-2 py-1.5 rounded border border-hairline surface-panel text-right"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-sans text-[10px] text-muted">Perda de Chapa (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={5}
                    value={wasteFactorPct}
                    onChange={(e) => setWasteFactorPct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                    className="w-full px-2 py-1.5 rounded border border-hairline surface-panel text-right"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="space-y-1">
                  <div className="flex justify-between text-[10.5px]">
                    <span className="text-muted">Margem de Lucro (Markup)</span>
                    <span className="font-mono font-semibold text-emerald-400">+{profitMarginPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={300}
                    step={5}
                    value={profitMarginPct}
                    onChange={(e) => setProfitMarginPct(Number(e.target.value))}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[10.5px]">
                    <span className="text-muted">Desconto Comercial</span>
                    <span className="font-mono font-semibold text-amber-300">{discountPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    step={1}
                    value={discountPct}
                    onChange={(e) => setDiscountPct(Number(e.target.value))}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
              </div>
            </div>

            {/* Terms */}
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[10.5px] text-muted">Prazo de Entrega</span>
                <input
                  type="text"
                  value={deliveryLeadTime}
                  onChange={(e) => setDeliveryLeadTime(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10.5px] text-muted">Validade (dias)</span>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={validityDays}
                  onChange={(e) => setValidityDays(Math.max(1, Number(e.target.value) || 7))}
                  className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated font-mono text-right"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-[10.5px] text-muted">Observações & Condições de Pagamento</span>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated text-[11px]"
              />
            </label>
          </div>

          {/* Right Live Financial Summary (2 cols) */}
          <div className="lg:col-span-2 flex flex-col justify-between gap-3">
            <div className="p-3.5 rounded-xl border border-hairline surface-elevated space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-display font-semibold text-xs">Resumo Financeiro</span>
                <span className="font-mono text-[10px] text-subtle">{quoteNumber}</span>
              </div>

              <div className="space-y-1.5 font-mono tabular-nums text-[11px]">
                <div className="flex justify-between text-muted">
                  <span className="font-sans">Material ({metrics.sheetAreaM2.toFixed(3)} m² + {wasteFactorPct}%)</span>
                  <span>{formatBRL(calc.materialUnitBRL)}</span>
                </div>
                <div className="flex justify-between text-muted">
                  <span className="font-sans">
                    Hora-Laser ({Math.max(1, Math.round(metrics.estimatedSeconds / 60))} min/un)
                  </span>
                  <span>{formatBRL(calc.laserTimeUnitBRL)}</span>
                </div>
                <div className="flex justify-between text-muted">
                  <span className="font-sans">Setup / Arte (rateado)</span>
                  <span>{formatBRL(calc.setupProratedUnitBRL)}</span>
                </div>
                {calc.extrasUnitBRL > 0 && (
                  <div className="flex justify-between text-muted">
                    <span className="font-sans">Insumos / Acabamento</span>
                    <span>{formatBRL(calc.extrasUnitBRL)}</span>
                  </div>
                )}

                <div className="pt-1.5 border-t border-hairline flex justify-between font-semibold">
                  <span className="font-sans">Custo Base Unitário</span>
                  <span>{formatBRL(calc.baseCostUnitBRL)}</span>
                </div>

                <div className="flex justify-between text-emerald-400">
                  <span className="font-sans flex items-center gap-1">
                    <TrendingUp className="w-3 h-3" /> Lucro Líquido Estimado ({quantity} un.)
                  </span>
                  <span className="font-semibold">{formatBRL(calc.totalProfitBRL)}</span>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-950/80 border border-[var(--accent)]/40 space-y-1">
                <div className="flex justify-between items-baseline">
                  <span className="text-[10.5px] text-muted">Preço Unitário ao Cliente</span>
                  <span className="font-mono font-bold text-sm text-[var(--accent)] tabular-nums">
                    {formatBRL(calc.unitPriceBRL)}
                  </span>
                </div>
                <div className="flex justify-between items-baseline pt-1 border-t border-white/10">
                  <span className="text-[11px] font-semibold">TOTAL ({quantity} un.)</span>
                  <span className="font-mono font-bold text-lg text-white tabular-nums">
                    {formatBRL(calc.totalPriceBRL)}
                  </span>
                </div>
                <div className="text-[10px] text-subtle pt-0.5 font-mono">
                  Tempo total de máquina: {calc.totalLaserMinutes.toFixed(0)} min · ~{calc.totalSheetsNeeded} chapa(s)
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="w-full py-2.5 px-4 rounded-lg btn-accent font-semibold text-xs flex items-center justify-center gap-2"
              >
                <FileDown className="w-4 h-4" />
                Baixar Orçamento Comercial (.PDF)
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-1.5 px-3 rounded-lg border border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]"
              >
                Voltar ao Projeto
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
