import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  CheckCircle2,
  CreditCard,
  KeyRound,
  LogOut,
  Mail,
  Monitor,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  X,
} from 'lucide-react';
import { SaasPlanConfig, SaasUserProfile } from '../types/cad';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  resendVerificationEmail,
  sendResetPassword,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../lib/firebase';

interface AccountAuthModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  userProfile: SaasUserProfile | null;
  plans: SaasPlanConfig[];
  cloudProjectsCount: number;
  instanceLabel: string;
  instanceId: string;
  onAuthSuccess: (msg: string) => void;
  onSignOut: () => void;
  onOpenAdminPanel: () => void;
}

function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Login por E-mail e Senha ainda não está ativado no Firebase Console (Authentication > Sign-in method > E-mail/senha). Você pode ativá-lo lá ou entrar agora com Google.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'E-mail ou senha incorretos. Verifique os dados ou clique em "Recuperar Senha".';
    case 'auth/email-already-in-use':
      return 'Este e-mail já possui conta cadastrada. Use a aba "Entrar".';
    case 'auth/weak-password':
      return 'A senha precisa ter pelo menos 6 caracteres.';
    case 'auth/invalid-email':
      return 'Informe um endereço de e-mail válido.';
    case 'auth/too-many-requests':
      return 'Muitas tentativas seguidas. Aguarde alguns instantes e tente novamente.';
    case 'auth/popup-closed-by-user':
      return 'Janela de login do Google foi fechada antes da conclusão.';
    case 'auth/unauthorized-domain':
      return `Domínio não autorizado no Firebase (${window.location.hostname}). Adicione este domínio em Firebase Console > Authentication > Settings > Domínios autorizados.`;
    default:
      return err instanceof Error ? err.message : 'Erro ao autenticar conta.';
  }
}

export const AccountAuthModal: React.FC<AccountAuthModalProps> = ({
  open,
  onClose,
  user,
  userProfile,
  plans,
  cloudProjectsCount,
  instanceLabel,
  instanceId,
  onAuthSuccess,
  onSignOut,
  onOpenAdminPanel,
}) => {
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (!open) return null;

  const activePlan =
    plans.find((p) => p.id === (userProfile?.planId ?? 'free')) ?? plans[0];

  const effectiveMaxProjects =
    userProfile?.customMaxCloudProjects ?? activePlan?.maxCloudProjects ?? 5;
  const effectiveMaxCameras =
    userProfile?.customMaxCameras ?? activePlan?.maxRemoteCameras ?? 1;

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email, password);
        onAuthSuccess('Login realizado com sucesso.');
        onClose();
      } else if (mode === 'signup') {
        if (password.length < 6) {
          setError('A senha deve conter no mínimo 6 caracteres.');
          setBusy(false);
          return;
        }
        await signUpWithEmail(email, password, displayName);
        onAuthSuccess('Conta criada! Enviamos um link de verificação para seu e-mail.');
        onClose();
      } else {
        await sendResetPassword(email);
        setInfo('E-mail de redefinição de senha enviado. Confira sua caixa de entrada.');
      }
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      await signInWithGoogle();
      onAuthSuccess('Conectado com sua conta Google.');
      onClose();
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    setError(null);
    setInfo(null);
    try {
      await resendVerificationEmail();
      setInfo('Link de verificação reenviado para o seu e-mail.');
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[90vh] rounded-xl border border-hairline surface-panel shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-hairline flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserIcon className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="text-sm font-semibold">
              {user ? 'Minha Conta & Plano SaaS' : 'Entrar ou Criar Conta · Cut And Grave'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-white/10 text-muted hover:text-[var(--text-primary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {!user ? (
            <>
              {/* Auth Tabs */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-lg border border-hairline surface-elevated">
                {(
                  [
                    ['login', 'Entrar'],
                    ['signup', 'Criar Conta'],
                    ['reset', 'Recuperar Senha'],
                  ] as const
                ).map(([tab, label]) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => {
                      setMode(tab);
                      setError(null);
                      setInfo(null);
                    }}
                    className={`py-1.5 rounded font-semibold transition-colors ${
                      mode === tab ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <form onSubmit={handleEmailSubmit} className="space-y-3">
                {mode === 'signup' && (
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
                    ? 'Entrar com E-mail e Senha'
                    : mode === 'signup'
                    ? 'Criar Conta Gratuita'
                    : 'Enviar Link de Recuperação'}
                </button>
              </form>

              <div className="flex items-center gap-3">
                <div className="flex-1 h-px bg-[var(--border-hairline)]" />
                <span className="text-[10px] uppercase tracking-wider text-muted">ou</span>
                <div className="flex-1 h-px bg-[var(--border-hairline)]" />
              </div>

              {/* Official Google Sign-in Button */}
              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleLogin}
                className="w-full py-2.5 px-4 rounded-lg bg-white text-slate-900 hover:bg-slate-100 font-semibold flex items-center justify-center gap-2.5 border border-slate-300 transition-colors disabled:opacity-50"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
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
                Continuar com Google (inclui Google Drive)
              </button>

              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-hairline surface-elevated text-[11px] text-muted">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                  <span>
                    Administração principal vinculada à conta Google{' '}
                    <span className="font-mono text-[var(--text-primary)]">{BOOTSTRAP_ADMIN_EMAIL}</span>
                  </span>
                </span>
              </div>

              {/* Plans Overview */}
              <div className="pt-2 border-t border-hairline space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                    Planos Cut And Grave SaaS
                  </span>
                  <span className="text-[10px] text-subtle">
                    Pagamentos online em breve · gestão via administrador
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {plans.map((p) => (
                    <div
                      key={p.id}
                      className="p-3 rounded-lg border border-hairline surface-elevated space-y-1.5"
                    >
                      <div className="font-semibold text-xs">{p.name}</div>
                      <div className="font-mono text-sm font-bold text-[var(--accent)]">
                        {p.priceMonthlyBRL === 0 ? 'Grátis' : `R$ ${p.priceMonthlyBRL}/mês`}
                      </div>
                      <ul className="text-[11px] text-muted space-y-0.5 pt-1">
                        <li>• {p.maxCloudProjects} projetos na nuvem</li>
                        <li>• {p.maxRemoteCameras} câmera(s) remota(s)</li>
                        <li>• {p.aiAuditsPerMonth} auditorias IA/mês</li>
                        <li>• {p.driveSyncEnabled ? 'Google Drive integrado' : 'Armazenamento local/nuvem'}</li>
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Logged-in Profile Card */}
              <div className="p-4 rounded-xl border border-hairline surface-elevated flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold truncate">
                      {userProfile?.displayName || user.displayName || 'Usuário'}
                    </span>
                    {userProfile?.role === 'admin' && (
                      <span className="px-2 py-0.5 rounded bg-[var(--accent-soft)] border border-[var(--accent)] text-[var(--accent)] text-[10px] font-semibold uppercase">
                        Administrador
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono ${
                        userProfile?.accountStatus === 'suspended'
                          ? 'bg-red-500/15 text-red-400'
                          : userProfile?.accountStatus === 'trial'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-emerald-500/15 text-emerald-400'
                      }`}
                    >
                      {userProfile?.accountStatus === 'suspended'
                        ? 'Suspensa'
                        : userProfile?.accountStatus === 'trial'
                        ? 'Trial'
                        : 'Ativa'}
                    </span>
                  </div>
                  <div className="text-muted font-mono text-[11px] truncate">{user.email}</div>
                  {user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase() && (
                    <div className="flex items-center gap-1.5 text-[11px] text-emerald-400 pt-0.5">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Conta Admin Google verificada ({BOOTSTRAP_ADMIN_EMAIL})
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {userProfile?.role === 'admin' && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenAdminPanel();
                        onClose();
                      }}
                      className="px-3 py-1.5 rounded-lg btn-accent font-semibold flex items-center gap-1.5"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Painel Admin
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onSignOut();
                      onClose();
                    }}
                    className="px-3 py-1.5 rounded-lg border border-hairline surface-panel hover:border-red-400/50 text-muted hover:text-red-400 flex items-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sair
                  </button>
                </div>
              </div>

              {!user.emailVerified && (
                <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-200 flex items-center justify-between gap-3">
                  <div className="text-[11px] leading-relaxed">
                    Seu e-mail ainda não foi verificado. Confirme o link enviado na sua caixa de entrada para liberar sincronização completa na nuvem.
                  </div>
                  <button
                    type="button"
                    onClick={handleResendVerification}
                    className="px-2.5 py-1.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 font-semibold shrink-0"
                  >
                    Reenviar Link
                  </button>
                </div>
              )}

              {error && (
                <div className="p-2.5 rounded-lg border border-red-500/40 bg-red-500/10 text-red-300 text-[11px]">
                  {error}
                </div>
              )}
              {info && (
                <div className="p-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 text-[11px]">
                  {info}
                </div>
              )}

              {/* Active Plan & Quotas */}
              {activePlan && (
                <div className="p-4 rounded-xl border border-hairline surface-elevated space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[var(--accent)]" />
                      <div>
                        <div className="font-semibold text-sm">Plano {activePlan.name}</div>
                        <div className="text-[11px] text-muted">{activePlan.tagline}</div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono font-bold text-sm text-[var(--accent)]">
                        {activePlan.priceMonthlyBRL === 0
                          ? 'Grátis'
                          : `R$ ${activePlan.priceMonthlyBRL}/mês`}
                      </div>
                      <div className="text-[10px] text-subtle">Cobrança online em breve</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-hairline">
                    <div className="p-2.5 rounded-lg surface-panel border border-hairline">
                      <div className="text-[10px] text-muted">Projetos Nuvem</div>
                      <div className="font-mono text-sm font-bold mt-0.5">
                        {cloudProjectsCount} / {effectiveMaxProjects}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg surface-panel border border-hairline">
                      <div className="text-[10px] text-muted">Câmeras Remotas</div>
                      <div className="font-mono text-sm font-bold mt-0.5">{effectiveMaxCameras}</div>
                    </div>
                    <div className="p-2.5 rounded-lg surface-panel border border-hairline">
                      <div className="text-[10px] text-muted">Auditorias IA / mês</div>
                      <div className="font-mono text-sm font-bold mt-0.5">
                        {activePlan.aiAuditsPerMonth}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-muted pt-1">
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      Múltiplas chapas (40×40 cm+) & Google Drive{' '}
                      {activePlan.driveSyncEnabled ? 'liberado' : 'no plano Pro/Studio'}
                    </span>
                    <span className="flex items-center gap-1 text-subtle">
                      <CreditCard className="w-3.5 h-3.5" />
                      Upgrade manual pelo admin
                    </span>
                  </div>
                </div>
              )}

              {/* Independent Multi-Instance Info */}
              <div className="p-3.5 rounded-xl border border-hairline surface-elevated flex items-start gap-3">
                <Monitor className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
                <div className="space-y-1 text-[11px] text-muted">
                  <div className="font-semibold text-[var(--text-primary)]">
                    Instância Independente: {instanceLabel}{' '}
                    <span className="font-mono text-[10px] text-subtle">({instanceId.slice(0, 8)})</span>
                  </div>
                  <p className="leading-relaxed">
                    Você pode abrir o Cut And Grave em outro computador com este mesmo login para monitorar o corte desta máquina ao vivo ou criar um projeto completamente separado sem conflito.
                  </p>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
