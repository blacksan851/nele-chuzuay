import React, { useEffect, useState, useCallback } from 'react';
import { UserPlus, Building2, Shield, Pencil, Trash2, Search, Users, Eye, EyeOff, KeyRound } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatDateTimePT } from '../lib/format';
import { AppRole, CompanyInfo, useAuth } from '../contexts/AuthContext';
import { useToast } from '../components/ui/Toast';
import { Modal } from '../components/ui/Modal';

const ALL_ROLES: Array<{ value: AppRole; label: string; scope: string }> = [
  { value: 'ADMINISTRADOR', label: 'Administrador', scope: 'Controlo total do ERP, equipa e configurações' },
  { value: 'GERENTE', label: 'Gerente', scope: 'Supervisão operacional, vendas, stock, finanças e equipa' },
  { value: 'COMERCIAL', label: 'Comercial', scope: 'Orçamentos, vendas, clientes, encomendas e caixa' },
  { value: 'DESIGNER', label: 'Designer', scope: 'Encomendas, artes de clientes e ordens de produção' },
  { value: 'PRODUCAO', label: 'Produção', scope: 'Ordens de produção, consumo de materiais e stock' },
  { value: 'FINANCEIRO', label: 'Financeiro', scope: 'Caixa diário, pagamentos, facturas, despesas e relatórios' },
  { value: 'ARMAZEM', label: 'Armazém', scope: 'Stock, inventário, compras, fornecedores e relatórios' },
];

const STAFF_ASSIGNABLE_ROLES = ALL_ROLES.filter((r) => r.value !== 'ADMINISTRADOR');

interface StaffMember {
  id: number;
  email: string;
  fullName: string;
  phone: string;
  role: AppRole;
  isActive: boolean;
  invitedBy?: string;
  hasPassword?: boolean;
  createdAt: string;
}

interface AuditLogRow {
  id: number;
  userEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export const StaffAndCompanyPage: React.FC = () => {
  const { profile, company, refreshProfile, hasRole } = useAuth();
  const { notifySuccess, notifyError } = useToast();

  const [tab, setTab] = useState<'staff' | 'company' | 'audit'>('staff');
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [staffSearch, setStaffSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | AppRole>('ALL');
  const [auditSearch, setAuditSearch] = useState('');

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteSubmitting, setInviteSubmitting] = useState(false);
  const [showCreatePass, setShowCreatePass] = useState(false);
  const [inviteForm, setInviteForm] = useState({
    email: '',
    fullName: '',
    phone: '',
    role: 'COMERCIAL' as AppRole,
    password: '',
  });

  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [showEditPass, setShowEditPass] = useState(false);
  const [editForm, setEditForm] = useState({
    fullName: '',
    phone: '',
    role: 'COMERCIAL' as AppRole,
    password: '',
  });

  const [compSaving, setCompSaving] = useState(false);
  const [compForm, setCompForm] = useState<Partial<CompanyInfo>>({
    name: company?.name || 'NELLP CHUZUAY – GRÁFICA & PUBLICIDADE',
    shortName: company?.shortName || 'NELLP CHUZUAY',
    nuit: company?.nuit || '',
    phone: company?.phone || '',
    whatsapp: company?.whatsapp || '',
    email: company?.email || '',
    address: company?.address || '',
    city: company?.city || 'Maputo',
    paymentTermsDefault: company?.paymentTermsDefault || '',
    defaultDesignFee: company?.defaultDesignFee ?? 500,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, aRes] = await Promise.all([
        apiFetch<StaffMember[]>('/api/staff'),
        apiFetch<AuditLogRow[]>('/api/audit-logs'),
      ]);
      setStaff(sRes);
      setAuditLogs(aRes);
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Falha ao carregar dados de equipa.');
    } finally {
      setLoading(false);
    }
  }, [notifyError]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (company) {
      setCompForm(company);
    }
  }, [company]);

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteSubmitting(true);
    try {
      await apiFetch('/api/staff', {
        method: 'POST',
        body: JSON.stringify(inviteForm),
      });
      notifySuccess(`Colaborador ${inviteForm.fullName} cadastrado com sucesso.`);
      setInviteOpen(false);
      setInviteForm({ email: '', fullName: '', phone: '', role: 'COMERCIAL', password: '' });
      setShowCreatePass(false);
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao cadastrar colaborador.');
    } finally {
      setInviteSubmitting(false);
    }
  };

  const handleUpdateStaff = async (id: number, patch: Partial<StaffMember>) => {
    try {
      await apiFetch(`/api/staff/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      notifySuccess('Colaborador actualizado.');
      if (id === profile?.id) {
        await refreshProfile();
      }
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao actualizar colaborador.');
    }
  };

  const openEditStaff = (member: StaffMember) => {
    setEditingStaff(member);
    setShowEditPass(false);
    setEditForm({
      fullName: member.fullName,
      phone: member.phone || '',
      role: member.role,
      password: '',
    });
  };

  const handleSaveEditStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStaff) return;
    setEditSubmitting(true);
    try {
      const payload: {
        fullName: string;
        phone: string;
        role?: AppRole;
        password?: string;
      } = {
        fullName: editForm.fullName,
        phone: editForm.phone,
      };
      if (editingStaff.id !== profile?.id && editingStaff.role !== 'ADMINISTRADOR') {
        payload.role = editForm.role;
      }
      if (editForm.password.trim()) {
        payload.password = editForm.password;
      }
      await apiFetch(`/api/staff/${editingStaff.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      notifySuccess(
        editForm.password.trim()
          ? 'Dados e palavra-passe do colaborador actualizados.'
          : 'Dados do colaborador actualizados.'
      );
      setEditingStaff(null);
      if (editingStaff.id === profile?.id) {
        await refreshProfile();
      }
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao actualizar colaborador.');
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleDeleteStaff = async (member: StaffMember) => {
    try {
      await apiFetch(`/api/staff/${member.id}`, { method: 'DELETE' });
      notifySuccess(`Utilizador ${member.email} removido.`);
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao remover utilizador.');
    }
  };

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setCompSaving(true);
    try {
      await apiFetch('/api/company', {
        method: 'PUT',
        body: JSON.stringify(compForm),
      });
      await refreshProfile();
      notifySuccess('Dados da empresa actualizados.');
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao guardar dados da empresa.');
    } finally {
      setCompSaving(false);
    }
  };

  const isAdmin = hasRole(['ADMINISTRADOR']);

  const filteredStaff = staff.filter((m) => {
    if (roleFilter !== 'ALL' && m.role !== roleFilter) return false;
    if (staffSearch.trim()) {
      const q = staffSearch.toLowerCase();
      return `${m.fullName} ${m.email} ${m.phone || ''} ${m.role}`.toLowerCase().includes(q);
    }
    return true;
  });

  const filteredLogs = auditLogs.filter((log) => {
    if (!auditSearch.trim()) return true;
    const q = auditSearch.toLowerCase();
    return `${log.userEmail} ${log.action} ${log.entityType} ${log.details}`.toLowerCase().includes(q);
  });

  const activeCount = staff.filter((m) => m.isActive).length;
  const withPasswordCount = staff.filter((m) => m.hasPassword !== false).length;
  const inactiveCount = staff.filter((m) => !m.isActive).length;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('staff')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'staff' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Funcionários &amp; Permissões ({staff.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('company')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'company' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Identidade da Empresa
          </button>
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'audit' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Registo de Auditoria
          </button>
        </div>

        {isAdmin && tab === 'staff' && (
          <button
            type="button"
            onClick={() => setInviteOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800 cursor-pointer whitespace-nowrap"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Cadastrar Colaborador
          </button>
        )}
      </div>

      {tab === 'staff' && (
        <div className="space-y-4">
          {/* Resumo da Equipa */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Total de Colaboradores</p>
              <p className="font-kpi text-2xl font-bold text-slate-900 mt-1">{staff.length}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Contas Activas</p>
              <p className="font-kpi text-2xl font-bold text-emerald-700 mt-1">{activeCount}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Com Senha Configurada</p>
              <p className="font-kpi text-2xl font-bold text-blue-700 mt-1">{withPasswordCount}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Contas Desactivadas</p>
              <p className="font-kpi text-2xl font-bold text-slate-600 mt-1">{inactiveCount}</p>
            </div>
          </div>

          {!isAdmin && (
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600 flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-700 shrink-0" />
              <span>
                Modo de consulta: apenas o <strong>ADMINISTRADOR</strong> único pode cadastrar colaboradores, definir palavras-passe ou alterar funções.
              </span>
            </div>
          )}

          {/* Filtros */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={staffSearch}
                onChange={(e) => setStaffSearch(e.target.value)}
                placeholder="Pesquisar por nome, email ou telefone..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'ALL' | AppRole)}
              className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
            >
              <option value="ALL">Todas as Funções</option>
              {ALL_ROLES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Colaborador</th>
                    <th className="py-3 px-4">Email &amp; Telefone (Login)</th>
                    <th className="py-3 px-4">Credencial</th>
                    <th className="py-3 px-4">Função / Acesso</th>
                    <th className="py-3 px-4">Estado</th>
                    <th className="py-3 px-4 text-right">Acções</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-slate-400">
                        A carregar equipa...
                      </td>
                    </tr>
                  ) : filteredStaff.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-xs text-slate-500">
                        Nenhum colaborador encontrado.
                      </td>
                    </tr>
                  ) : (
                    filteredStaff.map((m) => (
                      <tr key={m.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900">
                            {m.fullName}
                            {m.id === profile?.id && (
                              <span className="ml-2 text-[11px] font-medium text-blue-700">(Você)</span>
                            )}
                          </p>
                          {m.invitedBy && m.invitedBy !== 'SYSTEM_SETUP' && m.invitedBy !== 'SYSTEM_BOOTSTRAP' && (
                            <p className="text-[11px] text-slate-400">Criado por {m.invitedBy}</p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          <p>{m.email}</p>
                          {m.phone && <p className="text-slate-400 font-mono-num">{m.phone}</p>}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <span
                            className={
                              m.hasPassword === false
                                ? 'text-amber-700 font-medium inline-flex items-center gap-1'
                                : 'text-emerald-700 font-medium inline-flex items-center gap-1'
                            }
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            {m.hasPassword === false ? 'Sem Senha' : 'Senha Activa'}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          {isAdmin && m.id !== profile?.id && m.role !== 'ADMINISTRADOR' ? (
                            <select
                              value={m.role}
                              onChange={(e) =>
                                handleUpdateStaff(m.id, { role: e.target.value as AppRole })
                              }
                              className="px-2.5 py-1 text-xs border border-slate-200 rounded-md bg-white"
                            >
                              {STAFF_ASSIGNABLE_ROLES.map((r) => (
                                <option key={r.value} value={r.value}>
                                  {r.value}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-xs font-semibold text-blue-700">{m.role}</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs font-semibold">
                          <span className={m.isActive ? 'text-emerald-700' : 'text-red-700'}>
                            {m.isActive ? 'ACTIVO' : 'INACTIVO'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {isAdmin && (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditStaff(m)}
                                title="Editar dados ou redefinir senha"
                                className="p-1.5 text-xs border border-slate-200 rounded text-slate-600 hover:text-blue-700 hover:border-blue-300 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              {m.id !== profile?.id && m.role !== 'ADMINISTRADOR' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateStaff(m.id, { isActive: !m.isActive })}
                                    className="px-2.5 py-1 text-xs border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
                                  >
                                    {m.isActive ? 'Desactivar' : 'Reactivar'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteStaff(m)}
                                    title="Eliminar colaborador"
                                    className="p-1.5 text-xs border border-red-200 rounded text-red-600 hover:bg-red-50 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'company' && (
        <form
          onSubmit={handleSaveCompany}
          className="bg-white border border-slate-200 rounded-xl p-6 max-w-3xl space-y-4"
        >
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-blue-700" />
              <h3 className="font-display font-semibold text-sm text-slate-900">
                Dados Institucionais (impressos nos Orçamentos, Facturas e Recibos)
              </h3>
            </div>
            <img
              src={company?.logoUrl || '/assets/aistudio/image_6d01074a.png'}
              alt={company?.shortName || 'NELLP CHUZUAY'}
              className="h-10 w-auto object-contain rounded border border-slate-200 bg-white p-1 shrink-0"
            />
          </div>

          {!isAdmin && (
            <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
              Apenas o perfil <strong>ADMINISTRADOR</strong> pode alterar a identidade fiscal e dados institucionais da empresa.
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nome Legal</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={compForm.name || ''}
                onChange={(e) => setCompForm((p) => ({ ...p, name: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nome Curto</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={compForm.shortName || ''}
                onChange={(e) => setCompForm((p) => ({ ...p, shortName: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">NUIT</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={compForm.nuit || ''}
                onChange={(e) => setCompForm((p) => ({ ...p, nuit: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Telefone</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={compForm.phone || ''}
                onChange={(e) => setCompForm((p) => ({ ...p, phone: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">WhatsApp</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={compForm.whatsapp || ''}
                onChange={(e) => setCompForm((p) => ({ ...p, whatsapp: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                disabled={!isAdmin}
                value={compForm.email || ''}
                onChange={(e) => setCompForm((p) => ({ ...p, email: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Endereço</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={compForm.address || ''}
                onChange={(e) => setCompForm((p) => ({ ...p, address: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Cidade</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={compForm.city || ''}
                onChange={(e) => setCompForm((p) => ({ ...p, city: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Condições de Pagamento Padrão
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                value={compForm.paymentTermsDefault || ''}
                onChange={(e) => setCompForm((p) => ({ ...p, paymentTermsDefault: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Taxa de Design Padrão (MZN)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                disabled={!isAdmin}
                value={compForm.defaultDesignFee ?? 500}
                onChange={(e) =>
                  setCompForm((p) => ({
                    ...p,
                    defaultDesignFee: Number(e.target.value) || 0,
                  }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums disabled:bg-slate-50"
              />
            </div>
          </div>
          {isAdmin && (
            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={compSaving}
                className="px-5 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                {compSaving ? 'A guardar...' : 'Guardar Dados da Empresa'}
              </button>
            </div>
          )}
        </form>
      )}

      {tab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-blue-700" />
              <h3 className="font-display font-semibold text-sm text-slate-900">
                Registo de Auditoria do Sistema ({filteredLogs.length})
              </h3>
            </div>
            <div className="relative min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Filtrar utilizador, acção ou detalhe..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Data / Hora</th>
                  <th className="py-2.5 px-4">Utilizador</th>
                  <th className="py-2.5 px-4">Acção</th>
                  <th className="py-2.5 px-4">Entidade</th>
                  <th className="py-2.5 px-4">Detalhes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      Sem registos de auditoria correspondentes.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 px-4 tabular-nums text-slate-500 whitespace-nowrap">
                        {formatDateTimePT(log.createdAt)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{log.userEmail}</td>
                      <td className="py-2.5 px-4 font-mono-num font-semibold text-blue-700">
                        {log.action}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">
                        {log.entityType} #{log.entityId}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{log.details}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Cadastrar Colaborador */}
      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Cadastrar Novo Colaborador"
        subtitle="Defina o email, telefone, função e palavra-passe com que este colaborador irá aceder ao sistema."
      >
        <form onSubmit={handleCreateStaff} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nome Completo *
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={inviteForm.fullName}
                onChange={(e) => setInviteForm((p) => ({ ...p, fullName: e.target.value }))}
                placeholder="Ex.: Maria João"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Email de Acesso *
              </label>
              <input
                type="email"
                required
                value={inviteForm.email}
                onChange={(e) => setInviteForm((p) => ({ ...p, email: e.target.value }))}
                placeholder="colaborador@nellpchuzuay.co.mz"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Telefone / Número (também aceita no login)
              </label>
              <input
                type="text"
                value={inviteForm.phone}
                onChange={(e) => setInviteForm((p) => ({ ...p, phone: e.target.value }))}
                placeholder="+258 84 000 0000"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Função / Perfil *
              </label>
              <select
                value={inviteForm.role}
                onChange={(e) => setInviteForm((p) => ({ ...p, role: e.target.value as AppRole }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {STAFF_ASSIGNABLE_ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label} ({r.value})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="text-[11px] text-slate-500 -mt-2">
            Permissões: {STAFF_ASSIGNABLE_ROLES.find((r) => r.value === inviteForm.role)?.scope}
          </p>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Palavra-passe de Acesso * (mín. 6 caracteres)
            </label>
            <div className="relative">
              <input
                type={showCreatePass ? 'text' : 'password'}
                required
                minLength={6}
                value={inviteForm.password}
                onChange={(e) => setInviteForm((p) => ({ ...p, password: e.target.value }))}
                placeholder="Crie uma senha para este utilizador"
                className="w-full pl-3 pr-10 py-2 text-sm border border-slate-200 rounded-lg"
              />
              <button
                type="button"
                onClick={() => setShowCreatePass((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                {showCreatePass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setInviteOpen(false)}
              className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={inviteSubmitting}
              className="px-5 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg disabled:opacity-60 cursor-pointer"
            >
              {inviteSubmitting ? 'A cadastrar...' : 'Cadastrar Utilizador'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Editar Colaborador */}
      <Modal
        open={editingStaff !== null}
        onClose={() => setEditingStaff(null)}
        title={editingStaff ? `Editar Utilizador — ${editingStaff.email}` : 'Editar Utilizador'}
      >
        {editingStaff && (
          <form onSubmit={handleSaveEditStaff} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nome Completo *
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={editForm.fullName}
                onChange={(e) => setEditForm((p) => ({ ...p, fullName: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Telefone / WhatsApp
                </label>
                <input
                  type="text"
                  value={editForm.phone}
                  onChange={(e) => setEditForm((p) => ({ ...p, phone: e.target.value }))}
                  placeholder="+258 84 ..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Perfil de Acesso
                </label>
                {editingStaff.role === 'ADMINISTRADOR' || editingStaff.id === profile?.id ? (
                  <input
                    type="text"
                    disabled
                    value={editForm.role}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 text-slate-600"
                  />
                ) : (
                  <select
                    value={editForm.role}
                    onChange={(e) => setEditForm((p) => ({ ...p, role: e.target.value as AppRole }))}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {STAFF_ASSIGNABLE_ROLES.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label} ({r.value})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nova Palavra-passe (opcional — deixe em branco para manter a actual)
              </label>
              <div className="relative">
                <input
                  type={showEditPass ? 'text' : 'password'}
                  minLength={6}
                  value={editForm.password}
                  onChange={(e) => setEditForm((p) => ({ ...p, password: e.target.value }))}
                  placeholder="Nova senha (mínimo 6 caracteres)"
                  className="w-full pl-3 pr-10 py-2 text-sm border border-slate-200 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => setShowEditPass((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showEditPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingStaff(null)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={editSubmitting}
                className="px-5 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg disabled:opacity-60 cursor-pointer"
              >
                {editSubmitting ? 'A guardar...' : 'Guardar Alterações'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
