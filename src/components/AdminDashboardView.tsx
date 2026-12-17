import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ClipboardList,
  CreditCard,
  Download,
  ExternalLink,
  Layers,
  Radio,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  AccountStatus,
  AuditLogCategory,
  AuditLogEntry,
  RemoteMonitorSession,
  SaasPlanConfig,
  SaasPlanId,
  SaasUserProfile,
  UserRole,
} from '../types/cad';
import {
  listAllActiveMonitorSessionsForAdmin,
  listAllUsersForAdmin,
  listAuditLogsForAdmin,
  logUserActivity,
  saveSaasPlan,
  stopMonitorSessionDoc,
  updateUserAccountByAdmin,
} from '../lib/firebase';

interface AdminDashboardViewProps {
  currentAdminUid: string;
  instanceId?: string;
  plans: SaasPlanConfig[];
  onPlansUpdated: (next: SaasPlanConfig[]) => void;
  onNotify: (msg: string) => void;
}

type AdminSubTab = 'overview' | 'users' | 'plans' | 'monitors' | 'logs' | 'billing';

const LOG_CATEGORY_META: Record<AuditLogCategory, { label: string; colorClass: string }> = {
  auth: { label: 'Acesso', colorClass: 'bg-sky-500/15 text-sky-300' },
  project: { label: 'Projetos', colorClass: 'bg-emerald-500/15 text-emerald-300' },
  pattern: { label: 'Padrões', colorClass: 'bg-indigo-500/15 text-indigo-300' },
  drive: { label: 'Google Drive', colorClass: 'bg-amber-500/15 text-amber-300' },
  validator: { label: 'Validador', colorClass: 'bg-orange-500/15 text-orange-300' },
  camera: { label: 'Câmera', colorClass: 'bg-purple-500/15 text-purple-300' },
  machine: { label: 'Máquina', colorClass: 'bg-rose-500/15 text-rose-300' },
  admin: { label: 'Admin', colorClass: 'bg-red-500/15 text-red-300' },
};

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  currentAdminUid,
  instanceId,
  plans,
  onPlansUpdated,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<AdminSubTab>('overview');
  const [users, setUsers] = useState<SaasUserProfile[]>([]);
  const [sessions, setSessions] = useState<RemoteMonitorSession[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // User search & filter
  const [searchQuery, setSearchQuery] = useState('');
  const [planFilter, setPlanFilter] = useState<'all' | SaasPlanId>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | AccountStatus>('all');

  // Activity Log search & category filter
  const [logSearch, setLogSearch] = useState('');
  const [logCategoryFilter, setLogCategoryFilter] = useState<'all' | AuditLogCategory>('all');

  // Inline user editor modal state
  const [editingUser, setEditingUser] = useState<SaasUserProfile | null>(null);
  const [editRole, setEditRole] = useState<UserRole>('user');
  const [editPlan, setEditPlan] = useState<SaasPlanId>('free');
  const [editStatus, setEditStatus] = useState<AccountStatus>('active');
  const [editMaxProjects, setEditMaxProjects] = useState('');
  const [editMaxCameras, setEditMaxCameras] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [savingUser, setSavingUser] = useState(false);

  // Editable plans draft
  const [planDrafts, setPlanDrafts] = useState<SaasPlanConfig[]>(plans);
  const [savingPlanId, setSavingPlanId] = useState<SaasPlanId | null>(null);

  useEffect(() => {
    setPlanDrafts(plans);
  }, [plans]);

  const loadAdminData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [allUsers, allSessions, allLogs] = await Promise.all([
        listAllUsersForAdmin(),
        listAllActiveMonitorSessionsForAdmin(),
        listAuditLogsForAdmin(150).catch(() => [] as AuditLogEntry[]),
      ]);
      setUsers(allUsers);
      setSessions(allSessions);
      setAuditLogs(allLogs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar dados administrativos.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAdminData();
  }, []);

  const planPriceMap = useMemo(
    () => new Map(plans.map((p) => [p.id, p.priceMonthlyBRL])),
    [plans]
  );

  const kpis = useMemo(() => {
    const total = users.length;
    const active = users.filter((u) => u.accountStatus === 'active').length;
    const trial = users.filter((u) => u.accountStatus === 'trial').length;
    const suspended = users.filter((u) => u.accountStatus === 'suspended').length;
    const byPlan = {
      free: users.filter((u) => u.planId === 'free').length,
      pro: users.filter((u) => u.planId === 'pro').length,
      studio: users.filter((u) => u.planId === 'studio').length,
    };
    const estMrr = users.reduce((acc, u) => {
      if (u.accountStatus !== 'active') return acc;
      return acc + (planPriceMap.get(u.planId) ?? 0);
    }, 0);
    return { total, active, trial, suspended, byPlan, estMrr };
  }, [users, planPriceMap]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (planFilter !== 'all' && u.planId !== planFilter) return false;
      if (statusFilter !== 'all' && u.accountStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        u.email.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        (u.adminNotes ?? '').toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, planFilter, statusFilter]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return auditLogs.filter((entry) => {
      if (logCategoryFilter !== 'all' && entry.category !== logCategoryFilter) return false;
      if (!q) return true;
      return (
        entry.userEmail.toLowerCase().includes(q) ||
        entry.userName.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q) ||
        entry.summary.toLowerCase().includes(q) ||
        (entry.details ?? '').toLowerCase().includes(q)
      );
    });
  }, [auditLogs, logSearch, logCategoryFilter]);

  const handleExportLogsCsv = () => {
    const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;
    const header = ['Data/Hora', 'Usuário', 'E-mail', 'Categoria', 'Ação', 'Resumo', 'Detalhes', 'Estação'];
    const rows = filteredLogs.map((l) => [
      new Date(l.createdAt).toLocaleString('pt-BR'),
      l.userName,
      l.userEmail,
      l.category,
      l.action,
      l.summary,
      l.details ?? '',
      l.instanceId,
    ]);
    const csv = [header, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cut-and-grave-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openUserEditor = (u: SaasUserProfile) => {
    setEditingUser(u);
    setEditRole(u.role);
    setEditPlan(u.planId);
    setEditStatus(u.accountStatus);
    setEditMaxProjects(u.customMaxCloudProjects !== undefined ? String(u.customMaxCloudProjects) : '');
    setEditMaxCameras(u.customMaxCameras !== undefined ? String(u.customMaxCameras) : '');
    setEditNotes(u.adminNotes ?? '');
  };

  const handleSaveUserEdit = async () => {
    if (!editingUser) return;
    if (editingUser.uid === currentAdminUid && editRole !== 'admin') {
      onNotify('Você não pode remover seu próprio acesso de administrador.');
      return;
    }
    setSavingUser(true);
    try {
      const parsedProjects =
        editMaxProjects.trim() === '' ? null : Math.max(0, Number(editMaxProjects) || 0);
      const parsedCameras =
        editMaxCameras.trim() === '' ? null : Math.max(0, Number(editMaxCameras) || 0);

      await updateUserAccountByAdmin(editingUser.uid, {
        role: editRole,
        planId: editPlan,
        accountStatus: editStatus,
        customMaxCloudProjects: parsedProjects,
        customMaxCameras: parsedCameras,
        adminNotes: editNotes,
      });

      setUsers((prev) =>
        prev.map((u) =>
          u.uid === editingUser.uid
            ? {
                ...u,
                role: editRole,
                planId: editPlan,
                accountStatus: editStatus,
                customMaxCloudProjects: parsedProjects ?? undefined,
                customMaxCameras: parsedCameras ?? undefined,
                adminNotes: editNotes.trim() || undefined,
              }
            : u
        )
      );
      setEditingUser(null);
      onNotify(`Conta "${editingUser.email}" atualizada com sucesso.`);
      void logUserActivity({
        category: 'admin',
        action: 'admin.update_user',
        summary: `Conta ${editingUser.email} alterada para plano ${editPlan} (${editStatus}, papel ${editRole})`,
        instanceId,
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao atualizar conta.');
    } finally {
      setSavingUser(false);
    }
  };

  const handleSavePlan = async (plan: SaasPlanConfig) => {
    setSavingPlanId(plan.id);
    try {
      await saveSaasPlan(plan);
      const updated = planDrafts.map((p) => (p.id === plan.id ? plan : p));
      onPlansUpdated(updated);
      onNotify(`Plano "${plan.name}" salvo no Firebase.`);
      void logUserActivity({
        category: 'admin',
        action: 'admin.update_plan',
        summary: `Plano "${plan.name}" (${plan.id}) atualizado: R$ ${plan.priceMonthlyBRL}/mês, ${plan.maxCloudProjects} proj, ${plan.maxRemoteCameras} cam`,
        instanceId,
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar plano.');
    } finally {
      setSavingPlanId(null);
    }
  };

  const handleTerminateSession = async (sess: RemoteMonitorSession) => {
    try {
      await fetch(`/api/monitor/${encodeURIComponent(sess.id)}?k=${encodeURIComponent(sess.shareToken)}`, {
        method: 'DELETE',
      }).catch(() => {});
      await stopMonitorSessionDoc(sess.id);
      setSessions((prev) => prev.filter((s) => s.id !== sess.id));
      onNotify(`Sessão remota de "${sess.instanceLabel}" encerrada.`);
      void logUserActivity({
        category: 'admin',
        action: 'admin.stop_camera',
        summary: `Sessão remota "${sess.instanceLabel}" (${sess.ownerEmail}) encerrada pelo administrador`,
        instanceId,
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao encerrar sessão.');
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden surface-app">
      {/* Admin Sub-Header */}
      <div className="px-6 py-3.5 border-b border-hairline surface-panel flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-[var(--accent)]" />
          <div>
            <h1 className="text-sm font-bold leading-tight">Painel Administrativo · Gestão SaaS</h1>
            <p className="text-[11px] text-muted">
              Contas de usuários, planos de assinatura, quotas e monitoramento global
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 p-0.5 rounded-lg border border-hairline surface-elevated text-xs">
            {(
              [
                ['overview', 'Visão Geral', Activity],
                ['users', `Contas (${users.length})`, Users],
                ['plans', 'Planos SaaS', Layers],
                ['monitors', `Câmeras (${sessions.length})`, Radio],
                ['logs', `Logs (${auditLogs.length})`, ClipboardList],
                ['billing', 'Pagamentos', CreditCard],
              ] as Array<[AdminSubTab, string, React.FC<{ className?: string }>]>
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={`px-2.5 py-1.5 rounded font-medium flex items-center gap-1.5 transition-colors ${
                  subTab === id ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void loadAdminData()}
            disabled={loading}
            className="px-2.5 py-1.5 rounded-lg border border-hairline surface-elevated hover:border-[var(--accent)] text-xs flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>
      </div>

      {/* Main Scrollable Admin Body */}
      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {error && (
          <div className="p-3 rounded-lg border border-red-500/40 bg-red-500/10 text-red-300 text-xs">
            {error}
          </div>
        )}

        {/* TAB 1: OVERVIEW */}
        {subTab === 'overview' && (
          <div className="space-y-6 max-w-6xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl border border-hairline surface-panel space-y-1">
                <span className="text-[11px] uppercase tracking-wider text-muted">Total de Contas</span>
                <div className="text-2xl font-bold font-mono">{kpis.total}</div>
                <div className="text-[11px] text-muted">
                  {kpis.active} ativas · {kpis.trial} trial · {kpis.suspended} suspensas
                </div>
              </div>
              <div className="p-4 rounded-xl border border-hairline surface-panel space-y-1">
                <span className="text-[11px] uppercase tracking-wider text-muted">
                  Distribuição de Planos
                </span>
                <div className="text-2xl font-bold font-mono text-[var(--accent)]">
                  {kpis.byPlan.pro + kpis.byPlan.studio}{' '}
                  <span className="text-xs font-normal text-muted">pagos</span>
                </div>
                <div className="text-[11px] text-muted">
                  Free: {kpis.byPlan.free} · Pro: {kpis.byPlan.pro} · Studio: {kpis.byPlan.studio}
                </div>
              </div>
              <div className="p-4 rounded-xl border border-hairline surface-panel space-y-1">
                <span className="text-[11px] uppercase tracking-wider text-muted">
                  MRR Projetado (Simulação)
                </span>
                <div className="text-2xl font-bold font-mono text-emerald-400">
                  R$ {kpis.estMrr.toLocaleString('pt-BR')}
                </div>
                <div className="text-[11px] text-muted">Baseado nos planos atribuídos ativos</div>
              </div>
              <div className="p-4 rounded-xl border border-hairline surface-panel space-y-1">
                <span className="text-[11px] uppercase tracking-wider text-muted">
                  Câmeras Transmitindo Agora
                </span>
                <div className="text-2xl font-bold font-mono">{sessions.length}</div>
                <div className="text-[11px] text-muted">Estações com monitoramento ao vivo</div>
              </div>
            </div>

            <div className="rounded-xl border border-hairline surface-panel p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">
                  Últimas Contas Cadastradas
                </h2>
                <button
                  type="button"
                  onClick={() => setSubTab('users')}
                  className="text-xs text-[var(--accent)] hover:underline"
                >
                  Gerenciar todas →
                </button>
              </div>
              <div className="divide-y divide-[var(--border-hairline)] text-xs">
                {users.slice(0, 6).map((u) => (
                  <div key={u.uid} className="py-2.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{u.displayName}</div>
                      <div className="text-[11px] text-muted font-mono truncate">{u.email}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-2 py-0.5 rounded border border-hairline surface-elevated font-mono uppercase text-[10px]">
                        {u.planId}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          u.accountStatus === 'suspended'
                            ? 'bg-red-500/15 text-red-400'
                            : u.accountStatus === 'trial'
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-emerald-500/15 text-emerald-400'
                        }`}
                      >
                        {u.accountStatus}
                      </span>
                      <button
                        type="button"
                        onClick={() => openUserEditor(u)}
                        className="px-2 py-1 rounded border border-hairline hover:border-[var(--accent)] text-[11px]"
                      >
                        Editar
                      </button>
                    </div>
                  </div>
                ))}
                {users.length === 0 && (
                  <p className="py-6 text-center text-muted">Nenhuma conta registrada ainda.</p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: USERS MANAGEMENT */}
        {subTab === 'users' && (
          <div className="space-y-4 max-w-6xl">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar por nome, e-mail ou nota..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-hairline surface-panel text-xs"
                />
              </div>

              <select
                value={planFilter}
                onChange={(e) => setPlanFilter(e.target.value as 'all' | SaasPlanId)}
                className="px-3 py-2 rounded-lg border border-hairline surface-panel text-xs"
              >
                <option value="all">Todos os planos</option>
                <option value="free">Maker (Free)</option>
                <option value="pro">Oficina Pro</option>
                <option value="studio">Studio Indústria</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | AccountStatus)}
                className="px-3 py-2 rounded-lg border border-hairline surface-panel text-xs"
              >
                <option value="all">Todos os status</option>
                <option value="active">Ativo</option>
                <option value="trial">Trial</option>
                <option value="suspended">Suspenso</option>
              </select>
            </div>

            <div className="rounded-xl border border-hairline surface-panel overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-hairline surface-elevated text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="py-2.5 px-4">Conta</th>
                    <th className="py-2.5 px-3">Plano</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Papel</th>
                    <th className="py-2.5 px-3">Quotas Custom</th>
                    <th className="py-2.5 px-3">Último Acesso</th>
                    <th className="py-2.5 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {filteredUsers.map((u) => (
                    <tr key={u.uid} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4">
                        <div className="font-semibold">{u.displayName}</div>
                        <div className="text-[11px] font-mono text-muted">{u.email}</div>
                        {u.adminNotes && (
                          <div className="text-[10px] text-amber-300/80 mt-0.5 truncate max-w-[260px]">
                            Nota: {u.adminNotes}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <span className="px-2 py-0.5 rounded border border-hairline surface-elevated font-mono uppercase text-[10px]">
                          {u.planId}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                            u.accountStatus === 'suspended'
                              ? 'bg-red-500/15 text-red-400'
                              : u.accountStatus === 'trial'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-emerald-500/15 text-emerald-400'
                          }`}
                        >
                          {u.accountStatus === 'active'
                            ? 'Ativo'
                            : u.accountStatus === 'trial'
                            ? 'Trial'
                            : 'Suspenso'}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px]">
                        {u.role === 'admin' ? (
                          <span className="text-[var(--accent)] font-semibold">admin</span>
                        ) : (
                          <span className="text-muted">user</span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-muted">
                        {u.customMaxCloudProjects !== undefined || u.customMaxCameras !== undefined
                          ? `${u.customMaxCloudProjects ?? 'padrão'} proj · ${u.customMaxCameras ?? 'padrão'} cam`
                          : 'Padrão do plano'}
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-muted">
                        {new Date(u.lastSeenAt).toLocaleDateString('pt-BR')}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openUserEditor(u)}
                          className="px-2.5 py-1 rounded border border-hairline surface-elevated hover:border-[var(--accent)] font-medium"
                        >
                          Gerenciar
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredUsers.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-muted">
                        Nenhuma conta encontrada com os filtros atuais.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: PLANS EDITOR */}
        {subTab === 'plans' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 max-w-6xl">
            {planDrafts.map((plan, idx) => (
              <div
                key={plan.id}
                className="p-5 rounded-xl border border-hairline surface-panel flex flex-col gap-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono uppercase text-[11px] text-[var(--accent)] font-bold">
                    ID: {plan.id}
                  </span>
                  <label className="flex items-center gap-1.5 text-[11px] text-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={plan.isPublic}
                      onChange={(e) =>
                        setPlanDrafts((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, isPublic: e.target.checked } : p))
                        )
                      }
                      className="accent-[var(--accent)]"
                    />
                    Visível
                  </label>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-muted block">Nome do Plano</label>
                  <input
                    type="text"
                    value={plan.name}
                    onChange={(e) =>
                      setPlanDrafts((prev) =>
                        prev.map((p, i) => (i === idx ? { ...p, name: e.target.value } : p))
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-muted block">Descrição curta</label>
                  <input
                    type="text"
                    value={plan.tagline}
                    onChange={(e) =>
                      setPlanDrafts((prev) =>
                        prev.map((p, i) => (i === idx ? { ...p, tagline: e.target.value } : p))
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] text-muted block">Preço Mensal (R$)</label>
                    <input
                      type="number"
                      min={0}
                      value={plan.priceMonthlyBRL}
                      onChange={(e) =>
                        setPlanDrafts((prev) =>
                          prev.map((p, i) =>
                            i === idx ? { ...p, priceMonthlyBRL: Number(e.target.value) || 0 } : p
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-muted block">Projetos Nuvem</label>
                    <input
                      type="number"
                      min={1}
                      value={plan.maxCloudProjects}
                      onChange={(e) =>
                        setPlanDrafts((prev) =>
                          prev.map((p, i) =>
                            i === idx ? { ...p, maxCloudProjects: Number(e.target.value) || 1 } : p
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-muted block">Câmeras Remotas</label>
                    <input
                      type="number"
                      min={0}
                      value={plan.maxRemoteCameras}
                      onChange={(e) =>
                        setPlanDrafts((prev) =>
                          prev.map((p, i) =>
                            i === idx ? { ...p, maxRemoteCameras: Number(e.target.value) || 0 } : p
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-muted block">Auditorias IA/mês</label>
                    <input
                      type="number"
                      min={0}
                      value={plan.aiAuditsPerMonth}
                      onChange={(e) =>
                        setPlanDrafts((prev) =>
                          prev.map((p, i) =>
                            i === idx ? { ...p, aiAuditsPerMonth: Number(e.target.value) || 0 } : p
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated font-mono"
                    />
                  </div>
                </div>

                <div className="space-y-1.5 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={plan.driveSyncEnabled}
                      onChange={(e) =>
                        setPlanDrafts((prev) =>
                          prev.map((p, i) =>
                            i === idx ? { ...p, driveSyncEnabled: e.target.checked } : p
                          )
                        )
                      }
                      className="accent-[var(--accent)]"
                    />
                    Google Drive & Biblioteca Revisada
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={plan.multiSheetEnabled}
                      onChange={(e) =>
                        setPlanDrafts((prev) =>
                          prev.map((p, i) =>
                            i === idx ? { ...p, multiSheetEnabled: e.target.checked } : p
                          )
                        )
                      }
                      className="accent-[var(--accent)]"
                    />
                    Divisão em Múltiplas Chapas
                  </label>
                </div>

                <button
                  type="button"
                  disabled={savingPlanId === plan.id}
                  onClick={() => void handleSavePlan(plan)}
                  className="mt-auto py-2 rounded-lg btn-accent font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingPlanId === plan.id ? 'Salvando...' : 'Salvar Plano'}
                </button>
              </div>
            ))}
          </div>
        )}

        {/* TAB 4: GLOBAL CAMERA MONITORS */}
        {subTab === 'monitors' && (
          <div className="space-y-4 max-w-6xl">
            <div className="rounded-xl border border-hairline surface-panel overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-hairline surface-elevated text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="py-2.5 px-4">Estação</th>
                    <th className="py-2.5 px-3">Operador</th>
                    <th className="py-2.5 px-3">Máquina / Projeto</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Atualizado</th>
                    <th className="py-2.5 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {sessions.map((s) => (
                    <tr key={s.id}>
                      <td className="py-3 px-4 font-semibold">{s.instanceLabel}</td>
                      <td className="py-3 px-3 font-mono text-[11px] text-muted">{s.ownerEmail}</td>
                      <td className="py-3 px-3">
                        <div>{s.machineName}</div>
                        <div className="text-[11px] text-muted">
                          {s.projectName} · {s.sheetLabel}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-mono text-[10px]">
                          {s.status}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-muted">
                        {new Date(s.updatedAt).toLocaleTimeString('pt-BR')}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <a
                            href={`${window.location.origin}/?monitor=${encodeURIComponent(s.id)}&k=${encodeURIComponent(s.shareToken)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2 py-1 rounded border border-hairline surface-elevated hover:border-[var(--accent)] inline-flex items-center gap-1"
                          >
                            <ExternalLink className="w-3 h-3" />
                            Abrir
                          </a>
                          <button
                            type="button"
                            onClick={() => void handleTerminateSession(s)}
                            className="px-2 py-1 rounded border border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-500/20 inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                            Encerrar
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {sessions.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-muted">
                        Nenhuma câmera transmitindo ao vivo neste momento.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 5: ACTIVITY AUDIT LOGS */}
        {subTab === 'logs' && (
          <div className="space-y-4 max-w-6xl">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Filtrar por usuário, e-mail, ação ou detalhe..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-hairline surface-panel text-xs"
                />
              </div>

              <button
                type="button"
                onClick={handleExportLogsCsv}
                disabled={filteredLogs.length === 0}
                className="px-3 py-2 rounded-lg border border-hairline surface-panel hover:border-[var(--accent)] text-xs font-medium flex items-center gap-1.5 disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar CSV ({filteredLogs.length})
              </button>
            </div>

            {/* Category filter chips */}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setLogCategoryFilter('all')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium border ${
                  logCategoryFilter === 'all'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-hairline surface-panel text-muted'
                }`}
              >
                Todas ({auditLogs.length})
              </button>
              {(Object.keys(LOG_CATEGORY_META) as AuditLogCategory[]).map((cat) => {
                const count = auditLogs.filter((l) => l.category === cat).length;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setLogCategoryFilter(cat)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium border ${
                      logCategoryFilter === cat
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-hairline surface-panel text-muted'
                    }`}
                  >
                    {LOG_CATEGORY_META[cat].label} ({count})
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-hairline surface-panel overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-hairline surface-elevated text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="py-2.5 px-4">Data / Hora</th>
                    <th className="py-2.5 px-3">Usuário</th>
                    <th className="py-2.5 px-3">Categoria</th>
                    <th className="py-2.5 px-3">Ação & Resumo</th>
                    <th className="py-2.5 px-4 text-right">Estação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {filteredLogs.map((entry) => {
                    const meta = LOG_CATEGORY_META[entry.category] ?? LOG_CATEGORY_META.project;
                    return (
                      <tr key={entry.id} className="hover:bg-white/[0.02]">
                        <td className="py-2.5 px-4 font-mono text-[11px] text-muted whitespace-nowrap">
                          {new Date(entry.createdAt).toLocaleString('pt-BR')}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold">{entry.userName}</div>
                          <div className="text-[11px] font-mono text-muted">{entry.userEmail}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${meta.colorClass}`}>
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium">{entry.summary}</div>
                          <div className="text-[10px] font-mono text-muted">
                            {entry.action}
                            {entry.details ? ` · ${entry.details}` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-[10px] text-muted whitespace-nowrap">
                          {entry.instanceId.slice(0, 14)}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredLogs.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-muted">
                        Nenhuma atividade registrada com os filtros atuais.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 6: BILLING READINESS PLACEHOLDER */}
        {subTab === 'billing' && (
          <div className="max-w-3xl rounded-xl border border-hairline surface-panel p-6 space-y-4 text-xs">
            <div className="flex items-center gap-2.5">
              <CreditCard className="w-5 h-5 text-[var(--accent)]" />
              <div>
                <h2 className="text-sm font-bold">Módulo de Pagamentos & Assinaturas (Etapa Futura)</h2>
                <p className="text-[11px] text-muted">
                  A estrutura de contas, planos e limites já está ativa — cobrança automática será conectada quando o produto estiver pronto para lançamento.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div className="p-3.5 rounded-lg border border-hairline surface-elevated space-y-1">
                <div className="font-semibold">Já operacional hoje</div>
                <ul className="text-muted space-y-1 pt-1 leading-relaxed">
                  <li>• Cadastro e login de qualquer cliente (E-mail/Senha ou Google)</li>
                  <li>• Atribuição manual de plano (Free / Pro / Studio) e status (Ativo / Trial / Suspenso)</li>
                  <li>• Quotas personalizadas por cliente na aba Contas</li>
                  <li>• Edição em tempo real dos preços e limites na aba Planos SaaS</li>
                </ul>
              </div>
              <div className="p-3.5 rounded-lg border border-hairline surface-elevated space-y-1">
                <div className="font-semibold">Pronto para conectar na fase final</div>
                <ul className="text-muted space-y-1 pt-1 leading-relaxed">
                  <li>• Checkout Stripe / Mercado Pago (Pix + Cartão recorrente)</li>
                  <li>• Webhook seguro atualizando automaticamente plano e status da conta</li>
                  <li>• Portal de faturas, notas fiscais e cancelamento self-service</li>
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* User Edit Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-hairline surface-panel shadow-2xl overflow-hidden text-xs">
            <div className="px-4 py-3 border-b border-hairline flex items-center justify-between">
              <div>
                <div className="font-bold">{editingUser.displayName}</div>
                <div className="text-[11px] font-mono text-muted">{editingUser.email}</div>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1 rounded hover:bg-white/10 text-muted"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] text-muted block">Plano SaaS</label>
                  <select
                    value={editPlan}
                    onChange={(e) => setEditPlan(e.target.value as SaasPlanId)}
                    className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated"
                  >
                    <option value="free">Maker (Free)</option>
                    <option value="pro">Oficina Pro</option>
                    <option value="studio">Studio Indústria</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-muted block">Status da Conta</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as AccountStatus)}
                    className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated"
                  >
                    <option value="active">Ativo</option>
                    <option value="trial">Trial</option>
                    <option value="suspended">Suspenso</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-muted block">Nível de Acesso (Papel)</label>
                <select
                  value={editRole}
                  disabled={editingUser.uid === currentAdminUid}
                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                  className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated disabled:opacity-60"
                >
                  <option value="user">Usuário Padrão</option>
                  <option value="admin">Administrador SaaS</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] text-muted block">
                    Limite Projetos (vazio = plano)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editMaxProjects}
                    onChange={(e) => setEditMaxProjects(e.target.value)}
                    placeholder="Padrão"
                    className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-muted block">
                    Limite Câmeras (vazio = plano)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editMaxCameras}
                    onChange={(e) => setEditMaxCameras(e.target.value)}
                    placeholder="Padrão"
                    className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-muted block">Notas Internas do Admin</label>
                <textarea
                  rows={3}
                  maxLength={400}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Ex.: Cliente parceiro, licença promocional válida até dez/2026..."
                  className="w-full px-2.5 py-1.5 rounded border border-hairline surface-elevated resize-none"
                />
              </div>
            </div>

            <div className="px-4 py-3 border-t border-hairline flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-3 py-1.5 rounded border border-hairline text-muted hover:text-[var(--text-primary)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingUser}
                onClick={() => void handleSaveUserEdit()}
                className="px-3.5 py-1.5 rounded btn-accent font-semibold disabled:opacity-50"
              >
                {savingUser ? 'Salvando...' : 'Salvar Alterações'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
