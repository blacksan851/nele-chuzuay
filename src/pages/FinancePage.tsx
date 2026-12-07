import React, { useEffect, useState, useCallback } from 'react';
import { Plus, LockOpen, Lock, FileDown, CreditCard } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatDatePT, formatDateTimePT, formatMZN, todayISO } from '../lib/format';
import { generateReceiptPDF } from '../lib/documents';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../components/ui/Toast';
import { Modal } from '../components/ui/Modal';

interface FinanceSummary {
  openRegister: {
    id: number;
    openDate: string;
    openedAt: string;
    openedByName: string;
    openingBalance: number;
    totalEntradas: number;
    totalSaidas: number;
    currentBalance: number;
    movements: Array<{
      id: number;
      type: 'ENTRADA' | 'SAIDA';
      category: string;
      description: string;
      amount: number;
      method: string;
      createdAt: string;
    }>;
  } | null;
  registersHistory: Array<{
    id: number;
    openDate: string;
    openingBalance: number;
    expectedBalance: number | null;
    closingBalance: number | null;
    status: string;
    openedByName: string;
    closedByName: string;
  }>;
  payments: Array<{
    id: number;
    receiptNumber: string;
    direction: string;
    paymentType: string;
    method: string;
    amount: number;
    paymentDate: string;
    reference: string;
    notes: string;
    customerName: string;
    supplierName: string;
    orderCode: string;
  }>;
  expenses: Array<{
    id: number;
    code: string;
    categoryName: string;
    description: string;
    amount: number;
    paidAmount: number;
    expenseDate: string;
    status: string;
  }>;
  expenseCategories: Array<{ id: number; name: string }>;
  receivables: Array<{
    id: number;
    code: string;
    title: string;
    customerName: string;
    customerPhone: string;
    totalAmount: number;
    paidAmount: number;
    balanceDue: number;
  }>;
  payables: Array<{
    id: number;
    kind: 'COMPRA' | 'DESPESA';
    code: string;
    entityName: string;
    date: string;
    total: number;
    paid: number;
    pending: number;
  }>;
  kpis: {
    totalFacturado: number;
    totalRecebido: number;
    totalPorReceber: number;
    totalDespesas: number;
    totalCustosProducao: number;
    resultadoOperacional: number;
    fluxoCaixaLiquido: number;
  };
}

interface FinancePageProps {
  onOpenCheckout?: (orderId?: number | null) => void;
}

export const FinancePage: React.FC<FinancePageProps> = ({ onOpenCheckout }) => {
  const { company, hasRole } = useAuth();
  const { notifySuccess, notifyError } = useToast();

  const [tab, setTab] = useState<'cash' | 'payments' | 'expenses' | 'accounts'>('cash');
  const [data, setData] = useState<FinanceSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const [openRegModal, setOpenRegModal] = useState(false);
  const [openingBalance, setOpeningBalance] = useState(0);

  const [closeRegModal, setCloseRegModal] = useState(false);
  const [closingBalance, setClosingBalance] = useState(0);

  const [expenseModal, setExpenseModal] = useState(false);
  const [expForm, setExpForm] = useState({
    categoryId: 0,
    description: '',
    amount: 0,
    paidAmount: 0,
    expenseDate: todayISO(),
    paymentMethod: 'Numerário',
    notes: '',
  });

  const [payModal, setPayModal] = useState(false);
  const [payForm, setPayForm] = useState({
    orderId: 0,
    paymentType: 'PARCIAL' as 'ADIANTAMENTO' | 'PARCIAL' | 'LIQUIDACAO' | 'OUTRO',
    method: 'M-Pesa',
    amount: 0,
    reference: '',
    notes: '',
  });

  const [settleExpense, setSettleExpense] = useState<{
    id: number;
    code: string;
    description: string;
    pending: number;
  } | null>(null);
  const [settleAmount, setSettleAmount] = useState(0);
  const [settleMethod, setSettleMethod] = useState('Numerário');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<FinanceSummary>('/api/finance/summary');
      setData(res);
      if (res.expenseCategories.length > 0 && expForm.categoryId === 0) {
        setExpForm((p) => ({ ...p, categoryId: res.expenseCategories[0].id }));
      }
      if (res.openRegister) {
        setClosingBalance(res.openRegister.currentBalance);
      }
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Falha ao carregar dados financeiros.');
    } finally {
      setLoading(false);
    }
  }, [notifyError, expForm.categoryId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleOpenRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/finance/cash-register/open', {
        method: 'POST',
        body: JSON.stringify({ openingBalance }),
      });
      notifySuccess('Caixa diário aberto.');
      setOpenRegModal(false);
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao abrir caixa.');
    }
  };

  const handleCloseRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/finance/cash-register/close', {
        method: 'POST',
        body: JSON.stringify({ closingBalance }),
      });
      notifySuccess('Caixa diário fechado.');
      setCloseRegModal(false);
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao fechar caixa.');
    }
  };

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/finance/expenses', {
        method: 'POST',
        body: JSON.stringify(expForm),
      });
      notifySuccess('Despesa registada.');
      setExpenseModal(false);
      setExpForm((p) => ({ ...p, description: '', amount: 0, paidAmount: 0, notes: '' }));
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao registar despesa.');
    }
  };

  const handleCreatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/finance/payments', {
        method: 'POST',
        body: JSON.stringify({
          ...payForm,
          orderId: payForm.orderId || null,
        }),
      });
      notifySuccess('Recebimento registado.');
      setPayModal(false);
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao registar recebimento.');
    }
  };

  const handleSettleExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleExpense) return;
    try {
      await apiFetch(`/api/finance/expenses/${settleExpense.id}/pay`, {
        method: 'PATCH',
        body: JSON.stringify({ amount: settleAmount, method: settleMethod }),
      });
      notifySuccess(`Despesa ${settleExpense.code} liquidada.`);
      setSettleExpense(null);
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao liquidar despesa.');
    }
  };

  const canWrite = hasRole(['ADMINISTRADOR', 'GERENTE', 'FINANCEIRO']);

  return (
    <div className="space-y-6">
      {/* KPI Strip: Claro separation between Facturação, Recebido, Custos & Lucro */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total Facturado (Vendas)</p>
          <p className="mt-1.5 text-lg font-bold font-mono-num text-slate-900">
            {formatMZN(data?.kpis.totalFacturado)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Por receber: {formatMZN(data?.kpis.totalPorReceber)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Valores Efectivamente Recebidos</p>
          <p className="mt-1.5 text-lg font-bold font-mono-num text-emerald-700">
            {formatMZN(data?.kpis.totalRecebido)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Fluxo de caixa líquido: {formatMZN(data?.kpis.fluxoCaixaLiquido)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Despesas + Custos Directos</p>
          <p className="mt-1.5 text-lg font-bold font-mono-num text-red-700">
            {formatMZN((data?.kpis.totalDespesas || 0) + (data?.kpis.totalCustosProducao || 0))}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Produção: {formatMZN(data?.kpis.totalCustosProducao)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Resultado Operacional (Lucro)</p>
          <p
            className={`mt-1.5 text-lg font-bold font-mono-num ${
              (data?.kpis.resultadoOperacional || 0) >= 0 ? 'text-blue-700' : 'text-red-700'
            }`}
          >
            {formatMZN(data?.kpis.resultadoOperacional)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Facturação − Produção − Despesas</p>
        </div>
      </div>

      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: 'cash', label: 'Caixa Diário' },
              { id: 'payments', label: 'Recebimentos & Recibos' },
              { id: 'expenses', label: 'Despesas' },
              { id: 'accounts', label: 'Contas a Receber / Pagar' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                tab === t.id ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {canWrite && (
          <div className="flex flex-wrap gap-2">
            {!data?.openRegister ? (
              <button
                type="button"
                onClick={() => setOpenRegModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-700 text-white rounded-lg cursor-pointer"
              >
                <LockOpen className="w-3.5 h-3.5" /> Abrir Caixa
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setCloseRegModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-red-200 text-red-700 rounded-lg hover:bg-red-50 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" /> Fechar Caixa
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (onOpenCheckout && (data?.receivables.length || 0) > 0) {
                  onOpenCheckout(data?.receivables[0]?.id ?? null);
                  return;
                }
                setPayForm({
                  orderId: data?.receivables[0]?.id || 0,
                  paymentType: 'LIQUIDACAO',
                  method: 'M-Pesa',
                  amount: data?.receivables[0]?.balanceDue || 0,
                  reference: '',
                  notes: '',
                });
                setPayModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg cursor-pointer whitespace-nowrap"
            >
              <CreditCard className="w-3.5 h-3.5" />
              {(data?.receivables.length || 0) > 0 ? 'Pagar Factura (Caixa)' : 'Novo Recebimento'}
            </button>
            <button
              type="button"
              onClick={() => setExpenseModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Nova Despesa
            </button>
          </div>
        )}
      </div>

      {/* Tab 1: Caixa Diário */}
      {tab === 'cash' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            {loading ? (
              <p className="text-xs text-slate-400">A carregar caixa...</p>
            ) : data?.openRegister ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
                  <div>
                    <h3 className="font-display font-semibold text-sm text-slate-900">
                      Caixa Aberto ({formatDatePT(data.openRegister.openDate)})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Aberto por {data.openRegister.openedByName} em{' '}
                      {formatDateTimePT(data.openRegister.openedAt)}
                    </p>
                  </div>
                  <div className="flex gap-6 text-right">
                    <div>
                      <p className="text-[11px] text-slate-500">Saldo Inicial</p>
                      <p className="text-sm font-mono-num font-semibold">
                        {formatMZN(data.openRegister.openingBalance)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">Entradas</p>
                      <p className="text-sm font-mono-num font-semibold text-emerald-700">
                        +{formatMZN(data.openRegister.totalEntradas)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">Saídas</p>
                      <p className="text-sm font-mono-num font-semibold text-red-700">
                        -{formatMZN(data.openRegister.totalSaidas)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">Saldo Actual</p>
                      <p className="text-base font-mono-num font-bold text-blue-700">
                        {formatMZN(data.openRegister.currentBalance)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-600">
                        <th className="py-2 px-3">Hora</th>
                        <th className="py-2 px-3">Tipo</th>
                        <th className="py-2 px-3">Categoria</th>
                        <th className="py-2 px-3">Descrição</th>
                        <th className="py-2 px-3">Método</th>
                        <th className="py-2 px-3 text-right">Valor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.openRegister.movements.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-slate-400">
                            Sem movimentos neste turno de caixa.
                          </td>
                        </tr>
                      ) : (
                        data.openRegister.movements.map((m) => (
                          <tr key={m.id}>
                            <td className="py-2 px-3 text-slate-500 tabular-nums">
                              {formatDateTimePT(m.createdAt)}
                            </td>
                            <td
                              className={`py-2 px-3 font-semibold ${
                                m.type === 'ENTRADA' ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {m.type}
                            </td>
                            <td className="py-2 px-3">{m.category}</td>
                            <td className="py-2 px-3">{m.description}</td>
                            <td className="py-2 px-3">{m.method}</td>
                            <td className="py-2 px-3 text-right font-mono-num font-semibold">
                              {m.type === 'ENTRADA' ? '+' : '-'}
                              {formatMZN(m.amount)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="py-8 text-center space-y-2">
                <p className="text-sm font-medium text-slate-700">
                  O caixa diário encontra-se fechado.
                </p>
                <p className="text-xs text-slate-500">
                  Abra o caixa para registar entradas e saídas em tempo real.
                </p>
              </div>
            )}
          </div>

          {data && data.registersHistory.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200">
                <h3 className="font-display font-semibold text-sm text-slate-900">
                  Histórico de Turnos e Fechos de Caixa
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="py-2.5 px-4">Data</th>
                      <th className="py-2.5 px-4">Abertura</th>
                      <th className="py-2.5 px-4">Fecho</th>
                      <th className="py-2.5 px-4">Estado</th>
                      <th className="py-2.5 px-4 text-right">Saldo Inicial</th>
                      <th className="py-2.5 px-4 text-right">Saldo Esperado</th>
                      <th className="py-2.5 px-4 text-right">Saldo Contado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.registersHistory.map((reg) => (
                      <tr key={reg.id}>
                        <td className="py-2.5 px-4 tabular-nums font-medium text-slate-900">
                          {formatDatePT(reg.openDate)}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600">{reg.openedByName || '—'}</td>
                        <td className="py-2.5 px-4 text-slate-600">{reg.closedByName || '—'}</td>
                        <td className="py-2.5 px-4 font-semibold">
                          <span
                            className={
                              reg.status === 'ABERTO' ? 'text-emerald-700' : 'text-slate-600'
                            }
                          >
                            {reg.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num">
                          {formatMZN(reg.openingBalance)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num">
                          {reg.expectedBalance !== null ? formatMZN(reg.expectedBalance) : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-blue-700">
                          {reg.closingBalance !== null ? formatMZN(reg.closingBalance) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Pagamentos */}
      {tab === 'payments' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Recibo</th>
                  <th className="py-3 px-4">Data</th>
                  <th className="py-3 px-4">Entidade / Encomenda</th>
                  <th className="py-3 px-4">Tipo / Método</th>
                  <th className="py-3 px-4 text-right">Valor</th>
                  <th className="py-3 px-4 text-right">PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.payments || []).map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-4 font-mono-num text-xs font-semibold text-blue-700">
                      {p.receiptNumber}
                    </td>
                    <td className="py-3 px-4 text-xs tabular-nums">{formatDatePT(p.paymentDate)}</td>
                    <td className="py-3 px-4 text-xs">
                      <p className="font-medium text-slate-900">
                        {p.customerName || p.supplierName || '—'}
                      </p>
                      {p.orderCode && <p className="text-slate-400">Encomenda {p.orderCode}</p>}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {p.paymentType} · {p.method}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono-num font-semibold ${
                        p.direction === 'RECEITA' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {p.direction === 'RECEITA' ? '+' : '-'}
                      {formatMZN(p.amount)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {p.direction === 'RECEITA' && (
                        <button
                          type="button"
                          onClick={() =>
                            generateReceiptPDF({
                              company,
                              receiptNumber: p.receiptNumber,
                              paymentDate: p.paymentDate,
                              amount: p.amount,
                              method: p.method,
                              paymentType: p.paymentType,
                              orderCode: p.orderCode,
                              reference: p.reference,
                              notes: p.notes,
                              customerName: p.customerName || 'Cliente',
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-slate-200 rounded hover:border-blue-300 cursor-pointer"
                        >
                          <FileDown className="w-3.5 h-3.5 text-blue-700" />
                          Recibo
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Despesas */}
      {tab === 'expenses' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Código</th>
                  <th className="py-3 px-4">Data</th>
                  <th className="py-3 px-4">Categoria</th>
                  <th className="py-3 px-4">Descrição</th>
                  <th className="py-3 px-4">Estado</th>
                  <th className="py-3 px-4 text-right">Valor</th>
                  <th className="py-3 px-4 text-right">Pago</th>
                  <th className="py-3 px-4 text-right">Acção</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.expenses || []).map((e) => {
                  const pending = Math.max(0, e.amount - e.paidAmount);
                  return (
                    <tr key={e.id}>
                      <td className="py-3 px-4 font-mono-num text-xs font-semibold text-blue-700">
                        {e.code}
                      </td>
                      <td className="py-3 px-4 text-xs tabular-nums">{formatDatePT(e.expenseDate)}</td>
                      <td className="py-3 px-4 text-xs text-slate-600">{e.categoryName}</td>
                      <td className="py-3 px-4 text-slate-900">{e.description}</td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <span
                          className={e.status === 'PAGA' ? 'text-emerald-700' : 'text-amber-700'}
                        >
                          {e.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num font-semibold text-red-700">
                        {formatMZN(e.amount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-600">
                        {formatMZN(e.paidAmount)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {canWrite && pending > 0.01 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSettleExpense({
                                id: e.id,
                                code: e.code,
                                description: e.description,
                                pending,
                              });
                              setSettleAmount(pending);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-md cursor-pointer whitespace-nowrap"
                          >
                            <CreditCard className="w-3 h-3" />
                            Liquidar
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: Contas a Receber / Pagar */}
      {tab === 'accounts' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="font-display font-semibold text-sm text-slate-900 mb-3">
              Contas a Receber (Clientes)
            </h3>
            <div className="divide-y divide-slate-100 text-xs">
              {(data?.receivables || []).length === 0 ? (
                <p className="py-4 text-slate-400">Sem valores pendentes por receber.</p>
              ) : (
                data!.receivables.map((r) => (
                  <div key={r.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">
                        {r.code} · {r.customerName}
                      </p>
                      <p className="text-slate-500 truncate">{r.title}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono-num font-bold text-amber-700">
                        {formatMZN(r.balanceDue)}
                      </span>
                      {onOpenCheckout && canWrite && (
                        <button
                          type="button"
                          onClick={() => onOpenCheckout(r.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-md cursor-pointer whitespace-nowrap"
                        >
                          <CreditCard className="w-3 h-3" />
                          Pagar
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="font-display font-semibold text-sm text-slate-900 mb-3">
              Contas a Pagar (Fornecedores &amp; Despesas)
            </h3>
            <div className="divide-y divide-slate-100 text-xs">
              {(data?.payables || []).length === 0 ? (
                <p className="py-4 text-slate-400">Sem contas pendentes a pagar.</p>
              ) : (
                data!.payables.map((p) => (
                  <div
                    key={`${p.kind}-${p.id}`}
                    className="py-2.5 flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {p.code} · {p.entityName}
                      </p>
                      <p className="text-slate-500">
                        {p.kind} · {formatDatePT(p.date)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono-num font-bold text-red-700">
                        {formatMZN(p.pending)}
                      </span>
                      {p.kind === 'DESPESA' && canWrite && (
                        <button
                          type="button"
                          onClick={() => {
                            setSettleExpense({
                              id: p.id,
                              code: p.code,
                              description: p.entityName,
                              pending: p.pending,
                            });
                            setSettleAmount(p.pending);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-md cursor-pointer whitespace-nowrap"
                        >
                          <CreditCard className="w-3 h-3" />
                          Liquidar
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Abrir Caixa */}
      <Modal open={openRegModal} onClose={() => setOpenRegModal(false)} title="Abrir Caixa Diário">
        <form onSubmit={handleOpenRegister} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Saldo Inicial em Caixa (MZN)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={openingBalance}
              onChange={(e) => setOpeningBalance(Number(e.target.value) || 0)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setOpenRegModal(false)}
              className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-medium bg-emerald-700 text-white rounded-lg cursor-pointer"
            >
              Confirmar Abertura
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Fechar Caixa */}
      <Modal open={closeRegModal} onClose={() => setCloseRegModal(false)} title="Fechar Caixa Diário">
        <form onSubmit={handleCloseRegister} className="space-y-4">
          <p className="text-xs text-slate-600">
            Saldo esperado pelo sistema:{' '}
            <strong className="font-mono-num">
              {formatMZN(data?.openRegister?.currentBalance)}
            </strong>
          </p>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Saldo Contado no Fecho (MZN)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={closingBalance}
              onChange={(e) => setClosingBalance(Number(e.target.value) || 0)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCloseRegModal(false)}
              className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-medium bg-red-700 text-white rounded-lg cursor-pointer"
            >
              Confirmar Fecho
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Nova Despesa */}
      <Modal open={expenseModal} onClose={() => setExpenseModal(false)} title="Registar Despesa">
        <form onSubmit={handleCreateExpense} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Categoria *</label>
              <select
                value={expForm.categoryId}
                onChange={(e) => setExpForm((p) => ({ ...p, categoryId: Number(e.target.value) }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              >
                {(data?.expenseCategories || []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Data</label>
              <input
                type="date"
                value={expForm.expenseDate}
                onChange={(e) => setExpForm((p) => ({ ...p, expenseDate: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Descrição *</label>
            <input
              type="text"
              required
              value={expForm.description}
              onChange={(e) => setExpForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="Ex: Factura EDM Novembro / Combustível entrega"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Valor Total (MZN)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={expForm.amount}
                onChange={(e) => {
                  const val = Number(e.target.value) || 0;
                  setExpForm((p) => ({ ...p, amount: val, paidAmount: val }));
                }}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Valor Pago (MZN)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                max={expForm.amount}
                value={expForm.paidAmount}
                onChange={(e) =>
                  setExpForm((p) => ({ ...p, paidAmount: Number(e.target.value) || 0 }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Método</label>
              <select
                value={expForm.paymentMethod}
                onChange={(e) => setExpForm((p) => ({ ...p, paymentMethod: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              >
                <option>Numerário</option>
                <option>M-Pesa</option>
                <option>e-Mola</option>
                <option>Transferência Bancária</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setExpenseModal(false)}
              className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg cursor-pointer"
            >
              Guardar Despesa
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Novo Recebimento */}
      <Modal open={payModal} onClose={() => setPayModal(false)} title="Registar Recebimento">
        <form onSubmit={handleCreatePayment} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Encomenda em Dívida (opcional)
            </label>
            <select
              value={payForm.orderId}
              onChange={(e) => {
                const oid = Number(e.target.value);
                const rec = data?.receivables.find((r) => r.id === oid);
                setPayForm((p) => ({
                  ...p,
                  orderId: oid,
                  amount: rec ? rec.balanceDue : p.amount,
                }));
              }}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            >
              <option value={0}>Outro recebimento avulso</option>
              {(data?.receivables || []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} — {r.customerName} (Saldo: {formatMZN(r.balanceDue)})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Valor (MZN) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={payForm.amount}
                onChange={(e) =>
                  setPayForm((p) => ({ ...p, amount: Number(e.target.value) || 0 }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Método</label>
              <select
                value={payForm.method}
                onChange={(e) => setPayForm((p) => ({ ...p, method: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              >
                <option>M-Pesa</option>
                <option>e-Mola</option>
                <option>Numerário</option>
                <option>Transferência Bancária</option>
                <option>POS / Cartão</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tipo</label>
              <select
                value={payForm.paymentType}
                onChange={(e) =>
                  setPayForm((p) => ({
                    ...p,
                    paymentType: e.target.value as 'ADIANTAMENTO' | 'PARCIAL' | 'LIQUIDACAO' | 'OUTRO',
                  }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              >
                <option value="ADIANTAMENTO">Adiantamento</option>
                <option value="PARCIAL">Pagamento Parcial</option>
                <option value="LIQUIDACAO">Liquidação</option>
                <option value="OUTRO">Outro Recebimento</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Referência</label>
              <input
                type="text"
                value={payForm.reference}
                onChange={(e) => setPayForm((p) => ({ ...p, reference: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPayModal(false)}
              className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg cursor-pointer"
            >
              Confirmar Recebimento
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Liquidar Despesa Pendente */}
      <Modal
        open={settleExpense !== null}
        onClose={() => setSettleExpense(null)}
        title={settleExpense ? `Liquidar Despesa — ${settleExpense.code}` : 'Liquidar Despesa'}
        subtitle={settleExpense?.description}
      >
        {settleExpense && (
          <form onSubmit={handleSettleExpense} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Valor a Pagar (MZN) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={settleExpense.pending}
                  required
                  value={settleAmount}
                  onChange={(e) => setSettleAmount(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Método</label>
                <select
                  value={settleMethod}
                  onChange={(e) => setSettleMethod(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                >
                  <option>Numerário</option>
                  <option>M-Pesa</option>
                  <option>e-Mola</option>
                  <option>Transferência Bancária</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSettleExpense(null)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg cursor-pointer"
              >
                Confirmar Liquidação
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
