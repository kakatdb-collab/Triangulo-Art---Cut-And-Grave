import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Erro inesperado ao renderizar a interface.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[Cut And Grave] ErrorBoundary captured error:', error, info.componentStack);
  }

  private handleHardReset = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
      }
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)));
      }
      try {
        localStorage.setItem('cutandgrave_session_dirty_v1', '0');
        sessionStorage.clear();
      } catch {
        // ignore storage restrictions
      }
    } catch {
      // ignore cleanup failures
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="h-screen w-screen flex items-center justify-center surface-app p-6"
          style={{ backgroundColor: '#0b0f17', color: '#f1f5f9' }}
        >
          <div
            className="max-w-md w-full p-6 rounded-xl border border-hairline surface-panel space-y-4 shadow-2xl"
            style={{ backgroundColor: '#131924', borderColor: '#222b3b' }}
          >
            <div className="space-y-1">
              <h1 className="font-display font-semibold text-base text-slate-100">
                Algo interrompeu o Cut And Grave
              </h1>
              <p className="text-xs text-slate-400">
                O aplicativo detectou um erro de renderização e evitou uma tela em branco.
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 text-[11px] font-mono text-rose-300 break-words max-h-32 overflow-auto">
              {this.state.message}
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-md bg-orange-500 hover:bg-orange-600 text-white text-xs font-medium cursor-pointer"
              >
                Recarregar Interface
              </button>
              <button
                type="button"
                onClick={() => void this.handleHardReset()}
                className="px-4 py-2 rounded-md border border-slate-700 hover:bg-slate-800 text-slate-200 text-xs font-medium cursor-pointer"
              >
                Limpar Cache e Restaurar
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
