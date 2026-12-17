import React, { useMemo, useState } from 'react';
import { Barcode, QrCode, X } from 'lucide-react';
import { CadPanel, LayerRole } from '../types/cad';
import {
  buildVCardQrString,
  buildWifiQrString,
  CodeKind,
  computeQrMatrix,
  createBarcodePanel,
  createQrCodePanel,
  encodeCode128B,
  QrContactPayload,
  QrErrorCorrection,
  QrTabKind,
  QrWifiPayload,
} from '../engine/codeGenerators';

interface CodeGeneratorModalProps {
  open: boolean;
  onClose: () => void;
  activeSheetIndex: number;
  defaultX: number;
  defaultY: number;
  onInsertPanel: (panel: CadPanel) => void;
}

const TOLERANCE_OPTIONS: Array<{ value: QrErrorCorrection; label: string }> = [
  { value: 'L', label: '7%' },
  { value: 'M', label: '15%' },
  { value: 'Q', label: '25%' },
  { value: 'H', label: '30%' },
];

export const CodeGeneratorModal: React.FC<CodeGeneratorModalProps> = ({
  open,
  onClose,
  activeSheetIndex,
  defaultX,
  defaultY,
  onInsertPanel,
}) => {
  const [codeKind, setCodeKind] = useState<CodeKind>('qr');
  const [qrTab, setQrTab] = useState<QrTabKind>('content');
  const [tolerance, setTolerance] = useState<QrErrorCorrection>('Q');
  const [contentText, setContentText] = useState('');
  const [barcodeText, setBarcodeText] = useState('CUTANDGRAVE-01');
  const [showBarcodeText, setShowBarcodeText] = useState(true);

  const [wifi, setWifi] = useState<QrWifiPayload>({
    ssid: '',
    password: '',
    encryption: 'WPA',
    hidden: false,
  });

  const [contact, setContact] = useState<QrContactPayload>({
    firstName: '',
    lastName: '',
    address: '',
    phone: '',
    note: '',
    email: '',
    website: '',
  });

  const [sizeMm, setSizeMm] = useState(40);
  const [barcodeWidthMm, setBarcodeWidthMm] = useState(65);
  const [barcodeHeightMm, setBarcodeHeightMm] = useState(28);
  const [role, setRole] = useState<LayerRole>('engrave');
  const [includeCutBorder, setIncludeCutBorder] = useState(false);

  const resolvedQrPayload = useMemo(() => {
    if (qrTab === 'content') return contentText.trim();
    if (qrTab === 'wifi') return wifi.ssid.trim() ? buildWifiQrString(wifi) : '';
    const hasAnyContact =
      contact.firstName.trim() ||
      contact.lastName.trim() ||
      contact.phone.trim() ||
      contact.email.trim();
    return hasAnyContact ? buildVCardQrString(contact) : '';
  }, [qrTab, contentText, wifi, contact]);

  const canConfirm =
    codeKind === 'qr' ? resolvedQrPayload.length > 0 : barcodeText.trim().length > 0;

  const qrPreview = useMemo(() => {
    if (codeKind !== 'qr') return null;
    try {
      return computeQrMatrix(resolvedQrPayload || 'CutAndGrave', tolerance);
    } catch {
      return null;
    }
  }, [codeKind, resolvedQrPayload, tolerance]);

  const barcodePreview = useMemo(() => {
    if (codeKind !== 'barcode') return null;
    return encodeCode128B(barcodeText.trim() || 'CUTANDGRAVE');
  }, [codeKind, barcodeText]);

  if (!open) return null;

  const handleConfirm = () => {
    if (!canConfirm) return;
    if (codeKind === 'qr') {
      const labelPrefix =
        qrTab === 'wifi'
          ? `QR Wi-Fi (${wifi.ssid.trim().slice(0, 12)})`
          : qrTab === 'contact'
          ? `QR Contato (${contact.firstName.trim().slice(0, 12)})`
          : `Código QR (${contentText.trim().slice(0, 14)})`;
      const panel = createQrCodePanel({
        payload: resolvedQrPayload,
        label: labelPrefix,
        tolerance,
        sizeMm: Math.max(15, Math.min(200, sizeMm)),
        x: defaultX,
        y: defaultY,
        sheetIndex: activeSheetIndex,
        role,
        includeCutBorder,
      });
      onInsertPanel(panel);
    } else {
      const panel = createBarcodePanel({
        payload: barcodeText.trim(),
        widthMm: Math.max(25, Math.min(240, barcodeWidthMm)),
        heightMm: Math.max(12, Math.min(120, barcodeHeightMm)),
        x: defaultX,
        y: defaultY,
        sheetIndex: activeSheetIndex,
        role,
        showText: showBarcodeText,
        includeCutBorder,
      });
      onInsertPanel(panel);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-xl border border-hairline surface-panel shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-hairline flex items-center justify-between">
          <div className="flex items-center gap-2">
            {codeKind === 'qr' ? (
              <QrCode className="w-4 h-4 text-[var(--accent)]" />
            ) : (
              <Barcode className="w-4 h-4 text-[var(--accent)]" />
            )}
            <h2 className="text-sm font-semibold">Geração de código</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-white/10 text-muted hover:text-[var(--text-primary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-[1fr_190px] gap-5">
          <div className="space-y-4">
            {/* Code Type + Error Correction Tolerance */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-muted mb-1">Tipo de código</label>
                <select
                  value={codeKind}
                  onChange={(e) => setCodeKind(e.target.value as CodeKind)}
                  className="w-full px-2.5 py-1.5 rounded-md border border-hairline bg-[var(--bg-elevated)] text-xs focus:outline-none focus:border-[var(--accent)]"
                >
                  <option value="qr">Código QR</option>
                  <option value="barcode">Código de barras (Code 128)</option>
                </select>
              </div>

              {codeKind === 'qr' ? (
                <div>
                  <label className="block text-[11px] text-muted mb-1">Tolerância</label>
                  <select
                    value={tolerance}
                    onChange={(e) => setTolerance(e.target.value as QrErrorCorrection)}
                    className="w-full px-2.5 py-1.5 rounded-md border border-hairline bg-[var(--bg-elevated)] text-xs focus:outline-none focus:border-[var(--accent)]"
                  >
                    {TOLERANCE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="flex items-end pb-1">
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showBarcodeText}
                      onChange={(e) => setShowBarcodeText(e.target.checked)}
                      className="accent-[var(--accent)]"
                    />
                    Exibir texto abaixo das barras
                  </label>
                </div>
              )}
            </div>

            {codeKind === 'qr' ? (
              <>
                {/* QR Tabs: Conteúdo | Wi-Fi | Contato */}
                <div className="flex items-center gap-5 border-b border-hairline text-xs">
                  {(
                    [
                      { id: 'content', label: 'Conteúdo' },
                      { id: 'wifi', label: 'Wi-Fi' },
                      { id: 'contact', label: 'Contato' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setQrTab(tab.id)}
                      className={`pb-2 border-b-2 font-medium transition-colors ${
                        qrTab === tab.id
                          ? 'border-[var(--accent)] text-[var(--accent)]'
                          : 'border-transparent text-muted hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {qrTab === 'content' && (
                  <div>
                    <textarea
                      value={contentText}
                      onChange={(e) => setContentText(e.target.value.slice(0, 200))}
                      placeholder="Digite o conteúdo do código QR (link, texto, Pix, Instagram...)"
                      rows={4}
                      className="w-full px-3 py-2 rounded-md border border-hairline bg-[var(--bg-elevated)] text-xs resize-none focus:outline-none focus:border-[var(--accent)]"
                    />
                    <div className="text-right text-[10px] font-mono text-muted mt-1">
                      {contentText.length} / 200
                    </div>
                  </div>
                )}

                {qrTab === 'wifi' && (
                  <div className="space-y-2.5 text-xs">
                    <div className="grid grid-cols-[100px_1fr] items-center gap-2">
                      <label className="text-muted">Nome da rede</label>
                      <input
                        type="text"
                        value={wifi.ssid}
                        onChange={(e) => setWifi({ ...wifi, ssid: e.target.value })}
                        placeholder="SSID do Wi-Fi"
                        className="px-2.5 py-1.5 rounded border border-hairline bg-[var(--bg-elevated)] focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                    <div className="grid grid-cols-[100px_1fr] items-center gap-2">
                      <label className="text-muted">Senha</label>
                      <input
                        type="text"
                        value={wifi.password}
                        onChange={(e) => setWifi({ ...wifi, password: e.target.value })}
                        placeholder="Senha da rede"
                        className="px-2.5 py-1.5 rounded border border-hairline bg-[var(--bg-elevated)] focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                    <div className="grid grid-cols-[100px_1fr] items-center gap-2">
                      <label className="text-muted">Segurança</label>
                      <select
                        value={wifi.encryption}
                        onChange={(e) =>
                          setWifi({
                            ...wifi,
                            encryption: e.target.value as QrWifiPayload['encryption'],
                          })
                        }
                        className="px-2.5 py-1.5 rounded border border-hairline bg-[var(--bg-elevated)] focus:outline-none focus:border-[var(--accent)]"
                      >
                        <option value="WPA">WPA/WPA2</option>
                        <option value="WEP">WEP</option>
                        <option value="nopass">Sem senha</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-[100px_1fr] items-center gap-2">
                      <label className="text-muted">Rede oculta</label>
                      <input
                        type="checkbox"
                        checked={wifi.hidden}
                        onChange={(e) => setWifi({ ...wifi, hidden: e.target.checked })}
                        className="w-4 h-4 accent-[var(--accent)]"
                      />
                    </div>
                  </div>
                )}

                {qrTab === 'contact' && (
                  <div className="space-y-2 text-xs">
                    {(
                      [
                        ['firstName', 'Primeiro nome'],
                        ['lastName', 'Sobrenome'],
                        ['address', 'Endereço'],
                        ['phone', 'Número de tel.'],
                        ['note', 'Observação'],
                        ['email', 'E-mail'],
                        ['website', 'Site'],
                      ] as const
                    ).map(([field, label]) => (
                      <div key={field} className="grid grid-cols-[105px_1fr] items-center gap-2">
                        <label className="text-muted">{label}</label>
                        <input
                          type="text"
                          value={contact[field]}
                          onChange={(e) => setContact({ ...contact, [field]: e.target.value })}
                          className="px-2.5 py-1 rounded border border-hairline bg-[var(--bg-elevated)] focus:outline-none focus:border-[var(--accent)]"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div>
                <label className="block text-[11px] text-muted mb-1">
                  Conteúdo do código de barras (ASCII)
                </label>
                <input
                  type="text"
                  value={barcodeText}
                  onChange={(e) => setBarcodeText(e.target.value.slice(0, 64))}
                  placeholder="Ex.: PROD-2026-001"
                  className="w-full px-3 py-2 rounded-md border border-hairline bg-[var(--bg-elevated)] text-xs font-mono focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            )}

            {/* Physical Size & Laser Layer */}
            <div className="pt-2 border-t border-hairline grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              {codeKind === 'qr' ? (
                <div>
                  <label className="block text-[10px] text-muted mb-1">Tamanho (mm)</label>
                  <input
                    type="number"
                    min={15}
                    max={200}
                    value={sizeMm}
                    onChange={(e) => setSizeMm(Number(e.target.value) || 40)}
                    className="w-full px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] font-mono"
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-[10px] text-muted mb-1">Largura (mm)</label>
                    <input
                      type="number"
                      min={25}
                      max={240}
                      value={barcodeWidthMm}
                      onChange={(e) => setBarcodeWidthMm(Number(e.target.value) || 65)}
                      className="w-full px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-muted mb-1">Altura (mm)</label>
                    <input
                      type="number"
                      min={12}
                      max={120}
                      value={barcodeHeightMm}
                      onChange={(e) => setBarcodeHeightMm(Number(e.target.value) || 28)}
                      className="w-full px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] font-mono"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-[10px] text-muted mb-1">Camada</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as LayerRole)}
                  className="w-full px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)]"
                >
                  <option value="engrave">Gravação</option>
                  <option value="score">Marcação</option>
                  <option value="cut">Corte</option>
                </select>
              </div>

              <label className="flex items-center gap-1.5 pt-4 cursor-pointer text-[11px]">
                <input
                  type="checkbox"
                  checked={includeCutBorder}
                  onChange={(e) => setIncludeCutBorder(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                Borda de corte
              </label>
            </div>
          </div>

          {/* Live Vector Preview */}
          <div className="rounded-lg border border-hairline bg-[var(--bg-elevated)] p-3 flex flex-col items-center justify-center gap-2">
            <span className="text-[10px] uppercase tracking-wider text-muted font-semibold">
              Pré-visualização
            </span>
            <div className="w-40 h-40 rounded-md bg-white p-2.5 flex items-center justify-center shadow-inner">
              {codeKind === 'qr' && qrPreview ? (
                <svg
                  viewBox={`0 0 ${qrPreview.size} ${qrPreview.size}`}
                  className="w-full h-full"
                  shapeRendering="crispEdges"
                >
                  {qrPreview.modules.map((row, r) =>
                    row.map((dark, c) =>
                      dark ? (
                        <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#111827" />
                      ) : null
                    )
                  )}
                </svg>
              ) : barcodePreview ? (
                <div className="w-full flex flex-col items-center">
                  <svg
                    viewBox={`0 0 ${barcodePreview.totalModules} 48`}
                    className="w-full h-24"
                    preserveAspectRatio="none"
                  >
                    {barcodePreview.bars.map((b, idx) => (
                      <rect
                        key={idx}
                        x={b.startModule}
                        y={2}
                        width={b.widthModules}
                        height={44}
                        fill="#111827"
                      />
                    ))}
                  </svg>
                  {showBarcodeText && (
                    <span className="text-[9px] font-mono text-slate-900 mt-1 truncate max-w-full">
                      {barcodePreview.sanitizedText}
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-[11px] text-slate-400">Digite o conteúdo</span>
              )}
            </div>
            <div className="text-[10px] font-mono text-muted text-center">
              {codeKind === 'qr'
                ? `${sizeMm} × ${sizeMm} mm · Correção ${TOLERANCE_OPTIONS.find((t) => t.value === tolerance)?.label}`
                : `${barcodeWidthMm} × ${barcodeHeightMm} mm · Code 128`}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-hairline flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-md border border-hairline text-xs text-muted hover:text-[var(--text-primary)]"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={handleConfirm}
            className="px-4 py-1.5 rounded-md bg-[var(--accent)] text-slate-950 font-semibold text-xs disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 transition-all"
          >
            Confirmar
          </button>
        </div>
      </div>
    </div>
  );
};
