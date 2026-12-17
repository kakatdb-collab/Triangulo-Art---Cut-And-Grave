import React from 'react';
import { Download, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  onOpenIphoneGuide: () => void;
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  onOpenIphoneGuide,
  compact = false,
}) => {
  const { canInstallNatively, isInstalled, promptInstall } = usePWAInstall();

  const handleClick = async () => {
    if (canInstallNatively) {
      await promptInstall();
      return;
    }
    onOpenIphoneGuide();
  };

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      className="px-2.5 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200 text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
      title={
        canInstallNatively
          ? 'Instalar Cut And Grave como aplicativo neste dispositivo'
          : 'Abrir QR Code e instalar o App Acompanhamento no iPhone'
      }
    >
      {canInstallNatively ? (
        <>
          <Download className="w-3.5 h-3.5 text-emerald-400" />
          {!compact && <span>Instalar App</span>}
        </>
      ) : (
        <>
          <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
          {!compact && <span>{isInstalled ? 'App Instalado' : 'App iPhone'}</span>}
        </>
      )}
    </button>
  );
};
