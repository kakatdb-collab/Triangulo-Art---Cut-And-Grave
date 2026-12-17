import { jsPDF } from 'jspdf';
import {
  CostAndTimeMetrics,
  MachineProfile,
  MaterialPreset,
  SheetConfig,
} from '../types/cad';

export interface ClientQuoteInput {
  quoteNumber: string;
  studioName: string;
  studioContact: string;
  clientName: string;
  clientContact: string;
  projectName: string;
  material: MaterialPreset;
  machine: MachineProfile;
  sheet: SheetConfig;
  metrics: CostAndTimeMetrics;
  quantity: number;
  materialPricePerM2: number;
  machineHourlyRateBRL: number;
  setupDesignFeeBRL: number;
  extrasCostBRL: number;
  wasteFactorPct: number;
  profitMarginPct: number;
  discountPct: number;
  validityDays: number;
  deliveryLeadTime: string;
  notes: string;
}

export interface ClientQuoteBreakdown {
  materialUnitBRL: number;
  laserTimeUnitBRL: number;
  extrasUnitBRL: number;
  setupProratedUnitBRL: number;
  baseCostUnitBRL: number;
  profitUnitBRL: number;
  unitPriceBeforeDiscountBRL: number;
  unitPriceBRL: number;
  subtotalBRL: number;
  discountBRL: number;
  totalPriceBRL: number;
  totalCostBRL: number;
  totalProfitBRL: number;
  totalLaserMinutes: number;
  totalSheetsNeeded: number;
}

export function calculateClientQuote(input: ClientQuoteInput): ClientQuoteBreakdown {
  const qty = Math.max(1, Math.round(input.quantity || 1));
  const wasteMult = 1 + Math.max(0, input.wasteFactorPct) / 100;
  const areaPerUnitM2 = Math.max(0.001, input.metrics.sheetAreaM2);
  const materialUnitBRL = areaPerUnitM2 * wasteMult * Math.max(0, input.materialPricePerM2);

  const laserHoursPerUnit = Math.max(1, input.metrics.estimatedSeconds) / 3600;
  const laserTimeUnitBRL = laserHoursPerUnit * Math.max(0, input.machineHourlyRateBRL);

  const extrasUnitBRL = Math.max(0, input.extrasCostBRL);
  const setupProratedUnitBRL = Math.max(0, input.setupDesignFeeBRL) / qty;
  const baseCostUnitBRL = materialUnitBRL + laserTimeUnitBRL + extrasUnitBRL + setupProratedUnitBRL;

  const marginMult = Math.max(0, input.profitMarginPct) / 100;
  const profitUnitBRL = baseCostUnitBRL * marginMult;
  const unitPriceBeforeDiscountBRL = baseCostUnitBRL + profitUnitBRL;

  const subtotalBRL = unitPriceBeforeDiscountBRL * qty;
  const discountRate = Math.max(0, Math.min(80, input.discountPct)) / 100;
  const discountBRL = subtotalBRL * discountRate;
  const totalPriceBRL = Math.max(0, subtotalBRL - discountBRL);
  const unitPriceBRL = totalPriceBRL / qty;
  const totalCostBRL = baseCostUnitBRL * qty;
  const totalProfitBRL = totalPriceBRL - totalCostBRL;

  const totalLaserMinutes = (Math.max(1, input.metrics.estimatedSeconds) * qty) / 60;
  const totalSheetsNeeded = Math.max(1, input.metrics.sheetCount) * qty;

  return {
    materialUnitBRL,
    laserTimeUnitBRL,
    extrasUnitBRL,
    setupProratedUnitBRL,
    baseCostUnitBRL,
    profitUnitBRL,
    unitPriceBeforeDiscountBRL,
    unitPriceBRL,
    subtotalBRL,
    discountBRL,
    totalPriceBRL,
    totalCostBRL,
    totalProfitBRL,
    totalLaserMinutes,
    totalSheetsNeeded,
  };
}

function formatBRL(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatDuration(totalSeconds: number): string {
  const s = Math.max(1, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m}min`;
  if (m > 0) return `${m}min ${rem}s`;
  return `${rem}s`;
}

export function downloadClientQuotePdf(input: ClientQuoteInput): void {
  const calc = calculateClientQuote(input);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const margin = 16;
  const contentW = pageW - margin * 2;

  const today = new Date();
  const validUntil = new Date(today.getTime() + Math.max(1, input.validityDays) * 86400000);
  const todayStr = today.toLocaleDateString('pt-BR');
  const validStr = validUntil.toLocaleDateString('pt-BR');

  // Top Accent Header Band
  doc.setFillColor(15, 23, 42); // Slate-900
  doc.rect(0, 0, pageW, 38, 'F');
  doc.setFillColor(245, 158, 11); // Amber-500 accent bar
  doc.rect(0, 38, pageW, 1.8, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text((input.studioName || 'Oficina Cut And Grave').slice(0, 48), margin, 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    (input.studioContact || 'Corte & Gravação Laser de Precisão').slice(0, 72),
    margin,
    23
  );
  doc.text('ORÇAMENTO COMERCIAL · CORTE E GRAVAÇÃO LASER', margin, 31);

  // Quote Metadata Right Side
  doc.setTextColor(251, 191, 36);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(`Nº ${input.quoteNumber}`, pageW - margin, 16, { align: 'right' });

  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Emissão: ${todayStr}`, pageW - margin, 23, { align: 'right' });
  doc.text(`Validade: ${validStr} (${input.validityDays} dias)`, pageW - margin, 29, { align: 'right' });

  let y = 48;

  // Client & Project Summary Cards (2 columns)
  const colGap = 6;
  const colW = (contentW - colGap) / 2;

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, colW, 28, 2, 2, 'FD');
  doc.roundedRect(margin + colW + colGap, y, colW, 28, 2, 2, 'FD');

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('DADOS DO CLIENTE', margin + 4, y + 6);
  doc.text('ESPECIFICAÇÃO TÉCNICA', margin + colW + colGap + 4, y + 6);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text((input.clientName || 'Cliente / Consumidor').slice(0, 38), margin + 4, y + 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text((input.clientContact || 'Contato não informado').slice(0, 44), margin + 4, y + 19);
  doc.text(`Prazo estimado: ${input.deliveryLeadTime || '3 dias úteis'}`, margin + 4, y + 24.5);

  const rx = margin + colW + colGap + 4;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text((input.projectName || 'Projeto Laser').slice(0, 38), rx, y + 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Material: ${input.material.name} (${input.material.thicknessMm} mm)`,
    rx,
    y + 19
  );
  doc.text(
    `Peças: ${input.metrics.panelCount} | Chapa: ${input.sheet.widthMm}×${input.sheet.heightMm}mm (${input.metrics.sheetUtilizationPct.toFixed(0)}% aprov.)`,
    rx,
    y + 24.5
  );

  y += 36;

  // Production Parameters Strip
  doc.setFillColor(241, 245, 249);
  doc.roundedRect(margin, y, contentW, 14, 2, 2, 'F');
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('QUANTIDADE', margin + 5, y + 5.2);
  doc.text('TEMPO LASER / UN.', margin + 46, y + 5.2);
  doc.text('ÁREA ESTIMADA / UN.', margin + 96, y + 5.2);
  doc.text('EQUIPAMENTO', margin + 140, y + 5.2);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`${input.quantity} un.`, margin + 5, y + 11);
  doc.text(formatDuration(input.metrics.estimatedSeconds), margin + 46, y + 11);
  doc.text(`${input.metrics.sheetAreaM2.toFixed(3)} m² (${input.metrics.sheetCount} ch.)`, margin + 96, y + 11);
  doc.text(input.machine.name.slice(0, 24), margin + 140, y + 11);

  y += 22;

  // Itemized Table Header
  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, contentW, 8.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('DESCRIÇÃO DO ITEM / SERVIÇO', margin + 3, y + 5.6);
  doc.text('QTD', margin + 112, y + 5.6, { align: 'right' });
  doc.text('UNITÁRIO', margin + 144, y + 5.6, { align: 'right' });
  doc.text('SUBTOTAL', pageW - margin - 3, y + 5.6, { align: 'right' });

  y += 8.5;

  const lineItems: Array<{ label: string; detail: string; qty: string; unit: number; total: number }> = [
    {
      label: `Fabricação a Laser — ${input.projectName}`,
      detail: `${input.material.name} (${input.material.thicknessMm} mm) · ${input.metrics.panelCount} peças cortadas/gravadas (${input.metrics.boundingWidthMm.toFixed(0)}×${input.metrics.boundingHeightMm.toFixed(0)} mm)`,
      qty: `${input.quantity} un.`,
      unit: calc.unitPriceBeforeDiscountBRL,
      total: calc.subtotalBRL,
    },
  ];

  // Add optional transparency lines for setup/accessories if non-zero (informational)
  const detailLines: string[] = [
    `• Chapa & matéria-prima (${input.material.name}, incl. ${input.wasteFactorPct}% perda técnica): ${formatBRL(calc.materialUnitBRL)} / un.`,
    `• Operação de corte e gravação laser (${formatDuration(input.metrics.estimatedSeconds)} / un.): ${formatBRL(calc.laserTimeUnitBRL)} / un.`,
  ];
  if (input.setupDesignFeeBRL > 0) {
    detailLines.push(`• Preparação de arquivo / setup de máquina (rateado): ${formatBRL(input.setupDesignFeeBRL)} no lote.`);
  }
  if (input.extrasCostBRL > 0) {
    detailLines.push(`• Acabamento / insumos adicionais (cola, ferragens, embalagem): ${formatBRL(calc.extrasUnitBRL)} / un.`);
  }

  for (const row of lineItems) {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, contentW, 18, 'FD');

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(row.label.slice(0, 58), margin + 3, y + 6.5);

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(row.detail.slice(0, 74), margin + 3, y + 12.5);

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(row.qty, margin + 112, y + 9.5, { align: 'right' });
    doc.text(formatBRL(row.unit), margin + 144, y + 9.5, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.text(formatBRL(row.total), pageW - margin - 3, y + 9.5, { align: 'right' });

    y += 18;
  }

  y += 6;

  // Composition breakdown box (left) + Totals box (right)
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, 108, 34, 2, 2, 'FD');
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('COMPOSIÇÃO TÉCNICA DO SERVIÇO', margin + 4, y + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(51, 65, 85);
  detailLines.forEach((line, idx) => {
    doc.text(line.slice(0, 72), margin + 4, y + 12 + idx * 5.2);
  });

  // Right Totals Card
  const totX = margin + 114;
  const totW = contentW - 114;
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(totX, y, totW, 34, 2, 2, 'F');

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Subtotal:', totX + 4, y + 8);
  doc.text(formatBRL(calc.subtotalBRL), totX + totW - 4, y + 8, { align: 'right' });

  if (calc.discountBRL > 0.01) {
    doc.setTextColor(52, 211, 153);
    doc.text(`Desconto (${input.discountPct}%):`, totX + 4, y + 14);
    doc.text(`- ${formatBRL(calc.discountBRL)}`, totX + totW - 4, y + 14, { align: 'right' });
  } else {
    doc.text('Valor unitário:', totX + 4, y + 14);
    doc.text(formatBRL(calc.unitPriceBRL), totX + totW - 4, y + 14, { align: 'right' });
  }

  doc.setDrawColor(51, 65, 85);
  doc.line(totX + 4, y + 18.5, totX + totW - 4, y + 18.5);

  doc.setTextColor(251, 191, 36);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('TOTAL DO ORÇAMENTO', totX + 4, y + 24);
  doc.setFontSize(13.5);
  doc.setTextColor(255, 255, 255);
  doc.text(formatBRL(calc.totalPriceBRL), totX + totW - 4, y + 30.5, { align: 'right' });

  y += 44;

  // Commercial Conditions & Notes
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, y, contentW, 34, 2, 2, 'FD');

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('OBSERVAÇÕES & CONDIÇÕES COMERCIAIS', margin + 4, y + 6.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  const notesText =
    input.notes.trim() ||
    '• Pagamento: 50% na aprovação do pedido e 50% na entrega (PIX, cartão ou transferência).\n• Produção iniciada após confirmação de medidas, arte final e aprovação deste orçamento.\n• Pequenas variações de tonalidade e veios são naturais em MDF e madeiras.';
  const wrappedNotes = doc.splitTextToSize(notesText, contentW - 8);
  doc.text(wrappedNotes.slice(0, 5), margin + 4, y + 13);

  // Footer
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, 280, pageW - margin, 280);
  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Gerado por ${input.studioName || 'Cut And Grave'} em ${todayStr} · Orçamento ${input.quoteNumber}`,
    pageW / 2,
    285.5,
    { align: 'center' }
  );

  const safeSlug = (input.clientName || input.projectName || 'orcamento')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 32);
  doc.save(`orcamento-${input.quoteNumber.toLowerCase()}-${safeSlug || 'cliente'}.pdf`);
}
