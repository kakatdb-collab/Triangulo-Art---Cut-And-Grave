import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { BellRing, Check, Copy, ExternalLink, Share, Smartphone, X } from 'lucide-react';

interface IphonePairModalProps {
  open: boolean;
  onClose: () => void;
  onOpenIphonePreviewHere: () => void;
}

export const IphonePairModal: React.FC<IphonePairModalProps> = ({
  open,
  onClose,
  onOpenIphonePreviewHere,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const companionUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/?iphone=1` : '/?iphone=1';

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    QRCode.toDataURL(companionUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#0b101b', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, companionUrl]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(companionUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-hairline surface-panel shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-hairline flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center">
              <Smartphone className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <h2 className="font-display font-bold text-sm">App Acompanhamento iPhone</h2>
              <p className="text-[11px] text-muted">Progresso ao vivo + alerta quando o corte finalizar</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted hover:text-[var(--text-primary)] hover:bg-white/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Scannable QR Code */}
          <div className="flex flex-col items-center gap-2.5">
            <div className="p-3 rounded-2xl bg-white shadow-lg">
              {qrDataUrl ? (
                <img src={qrDataUrl} alt="QR Code App iPhone" className="w-44 h-44 block" />
              ) : (
                <div className="w-44 h-44 flex items-center justify-center text-xs text-slate-500">
                  Gerando QR...
                </div>
              )}
            </div>
            <p className="text-[11px] text-muted text-center max-w-xs">
              Aponte a câmera do seu <strong>iPhone</strong> para abrir o aplicativo e entre com a mesma conta.
            </p>
          </div>

          {/* Copyable Link */}
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              readOnly
              value={companionUrl}
              className="flex-1 px-2.5 py-2 rounded-lg border border-hairline surface-elevated font-mono text-[11px] text-muted"
            />
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="px-3 py-2 rounded-lg border border-hairline surface-elevated hover:border-[var(--accent)] text-xs font-medium flex items-center gap-1.5 shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copiado' : 'Copiar'}
            </button>
          </div>

          {/* 3-Step Single-Icon Home Screen Guide */}
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-2 text-[11px]">
            <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
              <BellRing className="w-3.5 h-3.5" />
              Instale apenas 1 vez (não precisa criar novo ícone!):
            </div>
            <ol className="space-y-1 text-muted list-decimal list-inside leading-relaxed">
              <li>
                Escaneie o QR Code acima no <strong>Safari</strong> (iPhone) ou <strong>Chrome</strong> (Android) uma única vez.
              </li>
              <li>
                Toque em{' '}
                <span className="inline-flex items-center gap-0.5 text-[var(--text-primary)] font-medium">
                  <Share className="w-3 h-3" /> Compartilhar
                </span>{' '}
                → <strong>Adicionar à Tela de Início</strong>.
              </li>
              <li>
                Pronto! O ícone <strong>CutAndGrave</strong> atualiza sozinho a cada melhoria e mostra <strong>todos os computadores da sua conta</strong> para você escolher a qual conectar.
              </li>
            </ol>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={onOpenIphonePreviewHere}
              className="flex-1 py-2 px-3 rounded-lg border border-hairline surface-elevated hover:border-[var(--accent)] text-xs font-medium flex items-center justify-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Abrir Painel iPhone Aqui
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg btn-accent text-xs font-semibold"
            >
              Concluir
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
