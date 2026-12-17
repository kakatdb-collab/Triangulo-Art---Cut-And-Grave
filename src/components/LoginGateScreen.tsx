import React, { useState } from 'react';
import { KeyRound, Lock, LogOut, Mail, ShieldAlert, ShieldCheck } from 'lucide-react';
import { AppAccessConfig } from '../types/cad';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  sendResetPassword,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../lib/firebase';

interface LoginGateScreenProps {
  accessConfig: AppAccessConfig;
  suspendedUserEmail?: string | null;
  onAuthSuccess: (msg: string) => void;
  onSignOut?: () => void;
}

function mapGateAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Login por E-mail e Senha ainda não está ativado no Firebase Console. Entre agora usando o botão do Google.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'E-mail ou senha incorretos. Confira os dados ou clique em "Recuperar Senha".';
    case 'auth/email-already-in-use':
      return 'Este e-mail já possui conta cadastrada. Use a aba "Entrar".';
    case 'auth/weak-password':
      return 'A senha precisa ter pelo menos 6 caracteres.';
    case 'auth/invalid-email':
      return 'Informe um endereço de e-mail válido.';
    case 'auth/too-many-requests':
      return 'Muitas tentativas seguidas. Aguarde alguns instantes e tente novamente.';
    case 'auth/popup-closed-by-user':
      return 'Janela de login do Google fechada antes da conclusão.';
    case 'auth/unauthorized-domain':
      return `Domínio não autorizado no Firebase (${window.location.hostname}). Adicione este domínio em Firebase Console > Authentication > Settings > Domínios autorizados.`;
    default:
      return err instanceof Error ? err.message : 'Erro ao autenticar conta.';
  }
}

export const LoginGateScreen: React.FC<LoginGateScreenProps> = ({
  accessConfig,
  suspendedUserEmail,
  onAuthSuccess,
  onSignOut,
}) => {
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleGoogleLogin = async () => {
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      await signInWithGoogle();
      onAuthSuccess('Login realizado com sua conta Google.');
    } catch (err) {
      setError(mapGateAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email, password);
        onAuthSuccess('Login realizado com sucesso.');
      } else if (mode === 'signup') {
        if (!accessConfig.allowNewSignups) {
          setError('O cadastro de novas contas está desativado pelo administrador.');
          setBusy(false);
          return;
        }
        if (password.length < 6) {
          setError('A senha precisa ter pelo menos 6 caracteres.');
          setBusy(false);
          return;
        }
        await signUpWithEmail(email, password, displayName);
        onAuthSuccess('Conta criada! Enviamos um link de verificação para seu e-mail.');
      } else {
        await sendResetPassword(email);
        setInfo('E-mail de recuperação enviado. Verifique sua caixa de entrada.');
      }
    } catch (err) {
      setError(mapGateAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  if (suspendedUserEmail) {
    return (
      <div className="min-h-screen w-screen surface-app flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-red-500/40 surface-panel shadow-2xl p-6 space-y-5 text-center">
          <div className="w-12 h-12 rounded-xl bg-red-500/15 border border-red-500/35 text-red-300 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-lg font-bold">Conta Temporariamente Suspensa</h1>
            <p className="text-xs text-muted leading-relaxed">
              O acesso para <span className="font-mono text-[var(--text-primary)]">{suspendedUserEmail}</span> foi suspenso pelo administrador do Cut And Grave.
            </p>
          </div>
          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              className="w-full py-2.5 rounded-lg border border-hairline surface-elevated hover:border-red-400/50 text-xs font-semibold flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              Sair e entrar com outra conta
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-screen surface-app flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-hairline surface-panel shadow-2xl overflow-hidden">
        {/* Top Brand Band */}
        <div className="px-6 pt-6 pb-5 border-b border-hairline space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-display font-bold text-base tracking-tight">
              Cut And Grave
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 font-mono text-[10px] font-semibold uppercase">
              <Lock className="w-3 h-3" />
              Login Obrigatório
            </span>
          </div>

          <div className="space-y-1">
            <h1 className="font-display text-xl font-bold tracking-tight">
              {accessConfig.gateHeadline}
            </h1>
            <p className="text-xs text-muted leading-relaxed">
              {accessConfig.gateMessage}
            </p>
          </div>
        </div>

        {/* Auth Body */}
        <div className="p-6 space-y-5 text-xs">
          {/* Primary Google Sign-in */}
          <button
            type="button"
            disabled={busy}
            onClick={handleGoogleLogin}
            className="w-full py-3 px-4 rounded-xl bg-white text-slate-900 hover:bg-slate-100 font-semibold flex items-center justify-center gap-2.5 border border-slate-300 transition-colors disabled:opacity-50"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
              />
            </svg>
            {busy ? 'Conectando...' : 'Entrar com Google'}
          </button>

          <div className="flex items-center gap-3">
            <div className="flex-1 h-px bg-[var(--border-hairline)]" />
            <span className="text-[10px] uppercase tracking-wider text-muted">ou e-mail e senha</span>
            <div className="flex-1 h-px bg-[var(--border-hairline)]" />
          </div>

          {/* Mode Tabs */}
          <div
            className={`grid gap-1 p-1 rounded-lg border border-hairline surface-elevated ${
              accessConfig.allowNewSignups ? 'grid-cols-3' : 'grid-cols-2'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
                setInfo(null);
              }}
              className={`py-1.5 rounded font-semibold transition-colors ${
                mode === 'login' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              Entrar
            </button>
            {accessConfig.allowNewSignups && (
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                  setInfo(null);
                }}
                className={`py-1.5 rounded font-semibold transition-colors ${
                  mode === 'signup' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
                }`}
              >
                Criar Conta
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMode('reset');
                setError(null);
                setInfo(null);
              }}
              className={`py-1.5 rounded font-semibold transition-colors ${
                mode === 'reset' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              Recuperar
            </button>
          </div>

          <form onSubmit={handleEmailSubmit} className="space-y-3">
            {mode === 'signup' && accessConfig.allowNewSignups && (
              <div className="space-y-1">
                <label className="text-[11px] text-muted block">Nome ou Oficina</label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ex.: Oficina Laser Silva"
                  className="w-full px-3 py-2 rounded-lg border border-hairline surface-elevated text-xs"
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="text-[11px] text-muted block">E-mail</label>
              <div className="relative">
                <Mail className="w-3.5 h-3.5 text-muted absolute left-3 top-2.5" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="voce@suaoficina.com.br"
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-hairline surface-elevated text-xs"
                />
              </div>
            </div>

            {mode !== 'reset' && (
              <div className="space-y-1">
                <label className="text-[11px] text-muted block">Senha</label>
                <div className="relative">
                  <KeyRound className="w-3.5 h-3.5 text-muted absolute left-3 top-2.5" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-hairline surface-elevated text-xs"
                  />
                </div>
              </div>
            )}

            {error && (
              <div className="p-2.5 rounded-lg border border-red-500/40 bg-red-500/10 text-red-300 text-[11px] leading-relaxed">
                {error}
              </div>
            )}
            {info && (
              <div className="p-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 text-[11px] leading-relaxed">
                {info}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-lg btn-accent font-semibold disabled:opacity-50"
            >
              {busy
                ? 'Processando...'
                : mode === 'login'
                ? 'Entrar no Programa'
                : mode === 'signup'
                ? 'Criar Conta e Entrar'
                : 'Enviar Link de Recuperação'}
            </button>
          </form>

          <div className="pt-2 border-t border-hairline flex items-center gap-2 text-[11px] text-muted">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span>
              Administrador principal:{' '}
              <span className="font-mono text-[var(--text-primary)]">{BOOTSTRAP_ADMIN_EMAIL}</span> (Google)
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
