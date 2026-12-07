import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Search, Eye, Pencil, Archive, CreditCard } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { apiFetch } from '../lib/api';
import { formatDatePT, formatMZN } from '../lib/format';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../components/ui/Toast';
import { Modal } from '../components/ui/Modal';

const customerSchema = z.object({
  name: z.string().min(2, 'Nome é obrigatório'),
  company: z.string(),
  phone: z.string().min(4, 'Telefone é obrigatório'),
  whatsapp: z.string(),
  email: z.string(),
  address: z.string(),
  nuit: z.string(),
  customerType: z.enum(['CLIENTE_FINAL', 'REVENDEDOR']),
  notes: z.string(),
});

type CustomerFormValues = z.infer<typeof customerSchema>;

interface CustomerRow {
  id: number;
  code: string;
  name: string;
  company: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  nuit: string;
  customer_type?: 'CLIENTE_FINAL' | 'REVENDEDOR';
  customerType?: 'CLIENTE_FINAL' | 'REVENDEDOR';
  notes: string;
  archived: boolean;
  created_at: string;
  order_count: number;
  total_billed: number;
  total_paid: number;
  total_debt: number;
}

interface CustomerDetail {
  customer: CustomerRow;
  orders: Array<{ id: number; code: string; title: string; status: string; totalAmount: number; paidAmount: number; entryDate: string }>;
  quotations: Array<{ id: number; code: string; status: string; totalAmount: number; issueDate: string }>;
  payments: Array<{ id: number; receiptNumber: string; amount: number; method: string; paymentDate: string }>;
  summary: { totalBilled: number; totalPaid: number; totalDebt: number; orderCount: number };
}

interface CustomersPageProps {
  onOpenCheckout?: (orderId?: number | null) => void;
}

export const CustomersPage: React.FC<CustomersPageProps> = ({ onOpenCheckout }) => {
  const { hasRole } = useAuth();
  const { notifySuccess, notifyError } = useToast();

  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [loading, setLoading] = useState(true);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerRow | null>(null);
  const [detail, setDetail] = useState<CustomerDetail | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CustomerFormValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      name: '',
      company: '',
      phone: '',
      whatsapp: '',
      email: '',
      address: '',
      nuit: '',
      customerType: 'CLIENTE_FINAL',
      notes: '',
    },
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await apiFetch<CustomerRow[]>(
        `/api/customers?archived=${showArchived}&q=${encodeURIComponent(search)}`
      );
      setCustomers(rows);
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Falha ao carregar clientes.');
    } finally {
      setLoading(false);
    }
  }, [showArchived, search, notifyError]);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    reset({
      name: '',
      company: '',
      phone: '',
      whatsapp: '',
      email: '',
      address: '',
      nuit: '',
      customerType: 'CLIENTE_FINAL',
      notes: '',
    });
    setFormModalOpen(true);
  };

  const openEdit = (c: CustomerRow) => {
    const resolvedType =
      (c.customer_type ?? c.customerType) === 'REVENDEDOR' ? 'REVENDEDOR' : 'CLIENTE_FINAL';
    setEditing(c);
    reset({
      name: c.name,
      company: c.company || '',
      phone: c.phone,
      whatsapp: c.whatsapp || '',
      email: c.email || '',
      address: c.address || '',
      nuit: c.nuit || '',
      customerType: resolvedType,
      notes: c.notes || '',
    });
    setFormModalOpen(true);
  };

  const onSubmit = async (values: CustomerFormValues) => {
    try {
      if (editing) {
        await apiFetch(`/api/customers/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(values),
        });
        notifySuccess('Cliente actualizado.');
      } else {
        await apiFetch('/api/customers', {
          method: 'POST',
          body: JSON.stringify(values),
        });
        notifySuccess('Cliente registado com sucesso.');
      }
      setFormModalOpen(false);
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao guardar cliente.');
    }
  };

  const openDetail = async (id: number) => {
    try {
      const res = await apiFetch<CustomerDetail>(`/api/customers/${id}`);
      setDetail(res);
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao carregar ficha do cliente.');
    }
  };

  const toggleArchive = async (c: CustomerRow) => {
    try {
      await apiFetch(`/api/customers/${c.id}/archive`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: !c.archived }),
      });
      notifySuccess(c.archived ? 'Cliente restaurado.' : 'Cliente arquivado.');
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao actualizar arquivo.');
    }
  };

  const canWrite = hasRole(['ADMINISTRADOR', 'GERENTE', 'COMERCIAL']);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 flex-1 min-w-[240px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar por nome, empresa, NUIT, telefone..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="rounded border-slate-300"
            />
            Mostrar arquivados
          </label>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Novo Cliente
          </button>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Código</th>
                <th className="py-3 px-4">Nome / Empresa</th>
                <th className="py-3 px-4">Contactos</th>
                <th className="py-3 px-4">NUIT</th>
                <th className="py-3 px-4 text-right">Facturado</th>
                <th className="py-3 px-4 text-right">Dívida</th>
                <th className="py-3 px-4 text-right">Acções</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-slate-400">
                    A carregar clientes...
                  </td>
                </tr>
              ) : customers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-xs text-slate-500">
                    Nenhum cliente encontrado.
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono-num text-xs font-semibold text-blue-700">
                      {c.code}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{c.name}</p>
                      <p className="text-xs text-slate-500">
                        {c.company ? `${c.company} · ` : ''}
                        <span
                          className={
                            (c.customer_type ?? c.customerType) === 'REVENDEDOR'
                              ? 'text-blue-700 font-medium'
                              : 'text-slate-500'
                          }
                        >
                          {(c.customer_type ?? c.customerType) === 'REVENDEDOR'
                            ? 'Revendedor'
                            : 'Cliente Final'}
                        </span>
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <p>{c.phone}</p>
                      {c.email && <p className="text-slate-400">{c.email}</p>}
                    </td>
                    <td className="py-3 px-4 font-mono-num text-xs text-slate-600">
                      {c.nuit || '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-slate-900">
                      {formatMZN(c.total_billed)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono-num font-semibold ${
                        Number(c.total_debt) > 0 ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {formatMZN(c.total_debt)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openDetail(c.id)}
                          title="Ver Ficha Completa"
                          className="p-1.5 rounded border border-slate-200 text-slate-600 hover:text-blue-700 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => openEdit(c)}
                            title="Editar"
                            className="p-1.5 rounded border border-slate-200 text-slate-600 hover:text-blue-700 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {hasRole(['ADMINISTRADOR', 'GERENTE']) && (
                          <button
                            type="button"
                            onClick={() => toggleArchive(c)}
                            title={c.archived ? 'Restaurar' : 'Arquivar'}
                            className="p-1.5 rounded border border-slate-200 text-slate-600 hover:text-amber-700 cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Criar / Editar Cliente */}
      <Modal
        open={formModalOpen}
        onClose={() => setFormModalOpen(false)}
        title={editing ? `Editar Cliente — ${editing.code}` : 'Novo Cliente'}
      >
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nome Completo *</label>
              <input
                {...register('name')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
              {errors.name && <p className="text-xs text-red-600 mt-1">{errors.name.message}</p>}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Empresa</label>
              <input
                {...register('company')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Telefone *</label>
              <input
                {...register('phone')}
                placeholder="+258 84 ..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
              {errors.phone && <p className="text-xs text-red-600 mt-1">{errors.phone.message}</p>}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">WhatsApp</label>
              <input
                {...register('whatsapp')}
                placeholder="+258 84 ..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                {...register('email')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">NUIT</label>
              <input
                {...register('nuit')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tipo de Cliente (Tabela de Preço)
              </label>
              <select
                {...register('customerType')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="CLIENTE_FINAL">Cliente Final (Preço Padrão)</option>
                <option value="REVENDEDOR">Revendedor (Preço de Revenda)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Endereço</label>
              <input
                {...register('address')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Notas</label>
            <textarea
              rows={2}
              {...register('notes')}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFormModalOpen(false)}
              className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg cursor-pointer"
            >
              {isSubmitting ? 'A guardar...' : 'Guardar Cliente'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Ficha 360 do Cliente */}
      <Modal
        open={detail !== null}
        onClose={() => setDetail(null)}
        title={detail ? `${detail.customer.code} — ${detail.customer.name}` : 'Ficha do Cliente'}
        subtitle={detail?.customer.company || detail?.customer.phone}
        maxWidthClass="max-w-3xl"
      >
        {detail && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="text-[11px] text-slate-500">Encomendas</p>
                <p className="text-lg font-bold font-mono-num">{detail.summary.orderCount}</p>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="text-[11px] text-slate-500">Total Facturado</p>
                <p className="text-sm font-bold font-mono-num">
                  {formatMZN(detail.summary.totalBilled)}
                </p>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="text-[11px] text-slate-500">Total Pago</p>
                <p className="text-sm font-bold font-mono-num text-emerald-700">
                  {formatMZN(detail.summary.totalPaid)}
                </p>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="text-[11px] text-slate-500">Dívida Actual</p>
                <p className="text-sm font-bold font-mono-num text-red-700">
                  {formatMZN(detail.summary.totalDebt)}
                </p>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-800 mb-2">
                Histórico de Encomendas ({detail.orders.length})
              </h4>
              {detail.orders.length === 0 ? (
                <p className="text-xs text-slate-400">Sem encomendas registadas.</p>
              ) : (
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
                  {detail.orders.map((o) => {
                    const pending = o.totalAmount - o.paidAmount;
                    return (
                      <div key={o.id} className="p-2.5 flex items-center justify-between gap-2">
                        <div>
                          <span className="font-mono-num font-semibold text-blue-700">{o.code}</span>
                          <span className="mx-2 text-slate-300">·</span>
                          <span className="text-slate-800">{o.title}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 tabular-nums">
                          <span className="font-medium">{formatMZN(o.totalAmount)}</span>
                          <span className="text-slate-500">({o.status})</span>
                          {pending > 0.01 &&
                            o.status !== 'Cancelado' &&
                            onOpenCheckout &&
                            hasRole(['ADMINISTRADOR', 'GERENTE', 'COMERCIAL', 'FINANCEIRO']) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDetail(null);
                                  onOpenCheckout(o.id);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-blue-700 hover:bg-blue-800 text-white rounded cursor-pointer whitespace-nowrap"
                              >
                                <CreditCard className="w-3 h-3" />
                                Pagar
                              </button>
                            )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-800 mb-2">
                Pagamentos Recebidos ({detail.payments.length})
              </h4>
              {detail.payments.length === 0 ? (
                <p className="text-xs text-slate-400">Sem pagamentos registados.</p>
              ) : (
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
                  {detail.payments.map((p) => (
                    <div key={p.id} className="p-2.5 flex items-center justify-between">
                      <span>
                        <strong className="font-mono-num">{p.receiptNumber}</strong> ·{' '}
                        {formatDatePT(p.paymentDate)} · {p.method}
                      </span>
                      <span className="font-mono-num font-semibold text-emerald-700">
                        {formatMZN(p.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
