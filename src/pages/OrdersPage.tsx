import React, { useEffect, useState, useCallback } from 'react';
import {
  Search,
  Eye,
  FileDown,
  MessageCircle,
  Upload,
  CreditCard,
  XCircle,
  Download,
  Trash2,
} from 'lucide-react';
import { apiFetch, downloadProtectedFile } from '../lib/api';
import { buildWhatsAppLink, formatDatePT, formatDateTimePT, formatMZN } from '../lib/format';
import { generateInvoicePDF, generateReceiptPDF } from '../lib/documents';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../components/ui/Toast';
import { Modal } from '../components/ui/Modal';

const ORDER_STATUSES = [
  'Pedido recebido',
  'Orçamento enviado',
  'Aguardando aprovação',
  'Aguardando pagamento',
  'Design em preparação',
  'Aguardando aprovação da arte',
  'Aguardando materiais',
  'Em produção',
  'Acabamento',
  'Controlo de qualidade',
  'Pronto para entrega',
  'Entregue',
  'Cancelado',
] as const;

interface OrderRow {
  id: number;
  code: string;
  customerId: number;
  title: string;
  description?: string;
  entryDate: string;
  deliveryDeadline: string;
  status: string;
  pricingTier?: string;
  includeDesign?: boolean;
  designFee?: number;
  subtotal: number;
  discountAmount: number;
  totalAmount: number;
  paidAmount: number;
  productionCost: number;
  balanceDue: number;
  paymentTerms: string;
  customer: {
    id: number;
    code?: string;
    name: string;
    company: string;
    phone: string;
    whatsapp: string;
    email?: string;
    address?: string;
    nuit: string;
  } | null;
  responsible: { id: number; fullName: string } | null;
  items: Array<{
    id: number;
    description: string;
    dimensions: string;
    quantity: number;
    unitPrice: number;
    discount: number;
    totalPrice: number;
  }>;
}

interface OrderDetail extends OrderRow {
  history: Array<{
    id: number;
    previousStatus: string | null;
    newStatus: string;
    notes: string;
    changedByName: string;
    createdAt: string;
  }>;
  payments: Array<{
    id: number;
    receiptNumber: string;
    amount: number;
    method: string;
    paymentType: string;
    paymentDate: string;
    reference: string;
    notes: string;
  }>;
  files: Array<{
    id: number;
    bucket: string;
    originalName: string;
    sizeBytes: number;
    createdAt: string;
  }>;
}

interface OrdersPageProps {
  onOpenCheckout?: (orderId?: number | null) => void;
}

export const OrdersPage: React.FC<OrdersPageProps> = ({ onOpenCheckout }) => {
  const { company, hasRole } = useAuth();
  const { notifySuccess, notifyError } = useToast();

  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [selectedOrder, setSelectedOrder] = useState<OrderDetail | null>(null);
  const [nextStatus, setNextStatus] = useState('');
  const [statusNote, setStatusNote] = useState('');

  const [payAmount, setPayAmount] = useState(0);
  const [payMethod, setPayMethod] = useState('M-Pesa');
  const [payType, setPayType] = useState<'ADIANTAMENTO' | 'PARCIAL' | 'LIQUIDACAO'>('PARCIAL');
  const [payRef, setPayRef] = useState('');

  const [cancelReason, setCancelReason] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);

  const [uploadBucket, setUploadBucket] = useState('artes_clientes');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await apiFetch<OrderRow[]>(
        `/api/orders?status=${encodeURIComponent(statusFilter)}&q=${encodeURIComponent(search)}`
      );
      setOrders(rows);
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Falha ao carregar encomendas.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, notifyError]);

  useEffect(() => {
    load();
  }, [load]);

  const openDetail = async (id: number) => {
    try {
      const detail = await apiFetch<OrderDetail>(`/api/orders/${id}`);
      setSelectedOrder(detail);
      setNextStatus(detail.status);
      setStatusNote('');
      setPayAmount(detail.balanceDue);
      setPayType(detail.paidAmount === 0 ? 'ADIANTAMENTO' : 'LIQUIDACAO');
      setCancelOpen(false);
      setCancelReason('');
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao abrir encomenda.');
    }
  };

  const handleUpdateStatus = async () => {
    if (!selectedOrder || !nextStatus) return;
    try {
      await apiFetch(`/api/orders/${selectedOrder.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, notes: statusNote }),
      });
      notifySuccess(`Estado actualizado para "${nextStatus}".`);
      await openDetail(selectedOrder.id);
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Falha ao actualizar estado.');
    }
  };

  const handleRegisterPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder || payAmount <= 0) return;
    try {
      await apiFetch('/api/finance/payments', {
        method: 'POST',
        body: JSON.stringify({
          orderId: selectedOrder.id,
          paymentType: payType,
          method: payMethod,
          amount: payAmount,
          reference: payRef,
        }),
      });
      notifySuccess('Pagamento registado.');
      setPayRef('');
      await openDetail(selectedOrder.id);
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao registar pagamento.');
    }
  };

  const handleCancelOrder = async () => {
    if (!selectedOrder) return;
    try {
      await apiFetch(`/api/orders/${selectedOrder.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelReason }),
      });
      notifySuccess('Encomenda cancelada e reservas de stock libertadas.');
      setCancelOpen(false);
      await openDetail(selectedOrder.id);
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Falha ao cancelar encomenda.');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedOrder) return;
    const fd = new FormData();
    fd.append('file', file);
    fd.append('bucket', uploadBucket);
    fd.append('entityType', 'ORDER');
    fd.append('entityId', String(selectedOrder.id));

    try {
      await apiFetch('/api/files/upload', { method: 'POST', body: fd });
      notifySuccess(`Ficheiro "${file.name}" anexado.`);
      await openDetail(selectedOrder.id);
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao carregar ficheiro.');
    } finally {
      e.target.value = '';
    }
  };

  const handleDeleteFile = async (fileId: number) => {
    if (!selectedOrder) return;
    try {
      await apiFetch(`/api/files/${fileId}`, { method: 'DELETE' });
      notifySuccess('Ficheiro removido.');
      await openDetail(selectedOrder.id);
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao remover ficheiro.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Pesquisar código, serviço ou cliente..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg bg-white"
        >
          <option value="ALL">Todos os Estados (13 fases)</option>
          {ORDER_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
      </div>

      {/* Orders Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Código</th>
                <th className="py-3 px-4">Cliente</th>
                <th className="py-3 px-4">Serviço / Título</th>
                <th className="py-3 px-4">Entrada / Entrega</th>
                <th className="py-3 px-4">Estado</th>
                <th className="py-3 px-4 text-right">Total</th>
                <th className="py-3 px-4 text-right">Em Dívida</th>
                <th className="py-3 px-4 text-right">Acções</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-slate-400">
                    A carregar encomendas...
                  </td>
                </tr>
              ) : orders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-xs text-slate-500">
                    Sem encomendas registadas para este filtro.
                  </td>
                </tr>
              ) : (
                orders.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono-num text-xs font-semibold text-blue-700 whitespace-nowrap">
                      {o.code}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{o.customer?.name || '—'}</p>
                      <p className="text-xs text-slate-500">{o.customer?.phone}</p>
                    </td>
                    <td className="py-3 px-4 max-w-xs truncate text-slate-800">{o.title}</td>
                    <td className="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDatePT(o.entryDate)} →{' '}
                      {o.deliveryDeadline ? formatDatePT(o.deliveryDeadline) : 'A definir'}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                      <span
                        className={
                          o.status === 'Entregue'
                            ? 'text-emerald-700'
                            : o.status === 'Cancelado'
                              ? 'text-red-700'
                              : o.status === 'Em produção'
                                ? 'text-blue-700'
                                : 'text-amber-700'
                        }
                      >
                        {o.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-slate-900 whitespace-nowrap">
                      {formatMZN(o.totalAmount)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono-num font-semibold whitespace-nowrap ${
                        o.balanceDue > 0 ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {formatMZN(o.balanceDue)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {o.balanceDue > 0.01 &&
                          o.status !== 'Cancelado' &&
                          onOpenCheckout &&
                          hasRole(['ADMINISTRADOR', 'GERENTE', 'FINANCEIRO', 'COMERCIAL']) && (
                            <button
                              type="button"
                              onClick={() => onOpenCheckout(o.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-lg cursor-pointer whitespace-nowrap"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              Pagar Factura
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() => openDetail(o.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:border-blue-300 hover:text-blue-700 cursor-pointer whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Gerir
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Detalhe Completo da Encomenda */}
      <Modal
        open={selectedOrder !== null}
        onClose={() => setSelectedOrder(null)}
        title={selectedOrder ? `${selectedOrder.code} — ${selectedOrder.title}` : 'Encomenda'}
        subtitle={
          selectedOrder
            ? `Cliente: ${selectedOrder.customer?.name || '—'} · Entrada: ${formatDatePT(selectedOrder.entryDate)}`
            : undefined
        }
        maxWidthClass="max-w-4xl"
      >
        {selectedOrder && (
          <div className="space-y-6">
            {/* Top Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200">
              <div className="text-xs text-slate-600">
                Tabela:{' '}
                <strong className="text-blue-700">
                  {selectedOrder.pricingTier === 'REVENDEDOR' ? 'Revendedor' : 'Cliente Final'}
                </strong>
                {selectedOrder.includeDesign && (selectedOrder.designFee || 0) > 0 && (
                  <>
                    {' · '}Design:{' '}
                    <strong className="font-mono-num text-slate-900">
                      {formatMZN(selectedOrder.designFee || 0)}
                    </strong>
                  </>
                )}
                {' · '}Total: <strong className="font-mono-num text-slate-900">{formatMZN(selectedOrder.totalAmount)}</strong> ·
                Pago: <strong className="font-mono-num text-emerald-700">{formatMZN(selectedOrder.paidAmount)}</strong> ·
                Saldo: <strong className="font-mono-num text-red-700">{formatMZN(selectedOrder.balanceDue)}</strong> ·
                Custo Produção: <strong className="font-mono-num">{formatMZN(selectedOrder.productionCost)}</strong>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    generateInvoicePDF({
                      company,
                      code: selectedOrder.code,
                      entryDate: selectedOrder.entryDate,
                      deliveryDeadline: selectedOrder.deliveryDeadline,
                      status: selectedOrder.status,
                      paymentTerms: selectedOrder.paymentTerms,
                      pricingTier: selectedOrder.pricingTier,
                      includeDesign: selectedOrder.includeDesign,
                      designFee: selectedOrder.designFee,
                      subtotal: selectedOrder.subtotal,
                      discountAmount: selectedOrder.discountAmount,
                      totalAmount: selectedOrder.totalAmount,
                      paidAmount: selectedOrder.paidAmount,
                      notes: selectedOrder.description,
                      responsibleName: selectedOrder.responsible?.fullName,
                      customer: selectedOrder.customer,
                      items: selectedOrder.items,
                      payments: selectedOrder.payments,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5 text-blue-700" />
                  Factura PDF
                </button>
                <a
                  href={buildWhatsAppLink(
                    selectedOrder.customer?.whatsapp || selectedOrder.customer?.phone,
                    `Olá ${selectedOrder.customer?.name || ''}, a sua encomenda ${selectedOrder.code} (${selectedOrder.title}) encontra-se no estado: ${selectedOrder.status}.`
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-emerald-200 text-emerald-700 rounded-lg hover:bg-emerald-50"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  WhatsApp
                </a>
                {selectedOrder.status !== 'Cancelado' &&
                  hasRole(['ADMINISTRADOR', 'GERENTE', 'COMERCIAL']) && (
                    <button
                      type="button"
                      onClick={() => setCancelOpen((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-red-200 text-red-700 rounded-lg hover:bg-red-50 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Cancelar
                    </button>
                  )}
              </div>
            </div>

            {cancelOpen && (
              <div className="p-4 bg-red-50 border border-red-200 rounded-lg space-y-3">
                <p className="text-xs font-semibold text-red-900">
                  Confirmar Cancelamento Autorizado (reservas de stock activas serão libertadas)
                </p>
                <input
                  type="text"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Motivo obrigatório do cancelamento..."
                  className="w-full px-3 py-2 text-xs bg-white border border-red-200 rounded-lg"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCancelOpen(false)}
                    className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                  >
                    Voltar
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelOrder}
                    className="px-3 py-1.5 text-xs font-medium bg-red-700 text-white rounded-md cursor-pointer"
                  >
                    Confirmar Cancelamento
                  </button>
                </div>
              </div>
            )}

            {/* Status Update */}
            {selectedOrder.status !== 'Cancelado' && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Estado da Encomenda
                  </label>
                  <select
                    value={nextStatus}
                    onChange={(e) => setNextStatus(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                  >
                    {ORDER_STATUSES.filter((s) => s !== 'Cancelado').map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Nota da Alteração
                  </label>
                  <input
                    type="text"
                    value={statusNote}
                    onChange={(e) => setStatusNote(e.target.value)}
                    placeholder="Ex: Arte aprovada pelo cliente"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="button"
                    onClick={handleUpdateStatus}
                    className="w-full px-3 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800 cursor-pointer"
                  >
                    Actualizar
                  </button>
                </div>
              </div>
            )}

            {/* Items */}
            <div>
              <h4 className="text-xs font-semibold text-slate-800 mb-2">Serviços Solicitados</h4>
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3">Descrição</th>
                      <th className="py-2 px-3">Dimensões</th>
                      <th className="py-2 px-3 text-right">Qtd</th>
                      <th className="py-2 px-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedOrder.items.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2 px-3 font-medium text-slate-900">{item.description}</td>
                        <td className="py-2 px-3 text-slate-500">{item.dimensions || '—'}</td>
                        <td className="py-2 px-3 text-right font-mono-num">{item.quantity}</td>
                        <td className="py-2 px-3 text-right font-mono-num font-semibold">
                          {formatMZN(item.totalPrice)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Payments + New Payment */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div>
                <h4 className="text-xs font-semibold text-slate-800 mb-2">
                  Pagamentos &amp; Recibos ({selectedOrder.payments.length})
                </h4>
                <div className="space-y-2 mb-3">
                  {selectedOrder.payments.length === 0 ? (
                    <p className="text-xs text-slate-400">Nenhum pagamento registado.</p>
                  ) : (
                    selectedOrder.payments.map((p) => (
                      <div
                        key={p.id}
                        className="p-2.5 border border-slate-200 rounded-lg flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-mono-num font-semibold text-slate-900">
                            {p.receiptNumber} · {formatMZN(p.amount)}
                          </p>
                          <p className="text-slate-500">
                            {formatDatePT(p.paymentDate)} · {p.method}
                          </p>
                        </div>
                        <div className="flex gap-1">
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
                                orderCode: selectedOrder.code,
                                reference: p.reference,
                                notes: p.notes,
                                customerName: selectedOrder.customer?.name || 'Cliente',
                                isProof: false,
                              })
                            }
                            className="px-2 py-1 border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
                          >
                            Recibo
                          </button>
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
                                orderCode: selectedOrder.code,
                                reference: p.reference,
                                notes: p.notes,
                                customerName: selectedOrder.customer?.name || 'Cliente',
                                isProof: true,
                              })
                            }
                            className="px-2 py-1 border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
                          >
                            Comprovativo
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {selectedOrder.balanceDue > 0 &&
                  selectedOrder.status !== 'Cancelado' &&
                  hasRole(['ADMINISTRADOR', 'GERENTE', 'FINANCEIRO', 'COMERCIAL']) && (
                    onOpenCheckout ? (
                      <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-lg space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-blue-900">
                            Saldo Pendente da Factura
                          </span>
                          <span className="font-mono-num font-bold text-blue-700">
                            {formatMZN(selectedOrder.balanceDue)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const oid = selectedOrder.id;
                            setSelectedOrder(null);
                            onOpenCheckout(oid);
                          }}
                          className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium bg-blue-700 text-white rounded-md hover:bg-blue-800 cursor-pointer whitespace-nowrap"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          Finalizar Pagamento na Página de Caixa
                        </button>
                      </div>
                    ) : (
                      <form
                        onSubmit={handleRegisterPayment}
                        className="p-3 bg-blue-50/50 border border-blue-200 rounded-lg space-y-2.5"
                      >
                        <p className="text-xs font-semibold text-blue-900 flex items-center gap-1.5">
                          <CreditCard className="w-3.5 h-3.5" /> Registar Pagamento
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            max={selectedOrder.balanceDue}
                            value={payAmount}
                            onChange={(e) => setPayAmount(Number(e.target.value) || 0)}
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md tabular-nums"
                            placeholder="Valor MZN"
                          />
                          <select
                            value={payMethod}
                            onChange={(e) => setPayMethod(e.target.value)}
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                          >
                            <option>M-Pesa</option>
                            <option>e-Mola</option>
                            <option>Numerário</option>
                            <option>Transferência Bancária</option>
                            <option>POS / Cartão</option>
                          </select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={payType}
                            onChange={(e) =>
                              setPayType(e.target.value as 'ADIANTAMENTO' | 'PARCIAL' | 'LIQUIDACAO')
                            }
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                          >
                            <option value="ADIANTAMENTO">Adiantamento</option>
                            <option value="PARCIAL">Pagamento Parcial</option>
                            <option value="LIQUIDACAO">Liquidação</option>
                          </select>
                          <input
                            type="text"
                            value={payRef}
                            onChange={(e) => setPayRef(e.target.value)}
                            placeholder="Referência"
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                          />
                        </div>
                        <button
                          type="submit"
                          className="w-full py-1.5 text-xs font-medium bg-blue-700 text-white rounded-md hover:bg-blue-800 cursor-pointer"
                        >
                          Confirmar Recebimento
                        </button>
                      </form>
                    )
                  )}
              </div>

              {/* Files & History */}
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-xs font-semibold text-slate-800">
                      Ficheiros Associados ({selectedOrder.files.length})
                    </h4>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={uploadBucket}
                        onChange={(e) => setUploadBucket(e.target.value)}
                        className="px-2 py-1 text-[11px] border border-slate-200 rounded"
                      >
                        <option value="artes_clientes">Arte do Cliente</option>
                        <option value="producao">Ficheiro Produção</option>
                        <option value="comprovativos">Comprovativo</option>
                      </select>
                      <label className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-slate-900 text-white rounded cursor-pointer">
                        <Upload className="w-3 h-3" />
                        Anexar
                        <input type="file" onChange={handleFileUpload} className="hidden" />
                      </label>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    {selectedOrder.files.length === 0 ? (
                      <p className="text-xs text-slate-400">Sem ficheiros anexados.</p>
                    ) : (
                      selectedOrder.files.map((f) => (
                        <div
                          key={f.id}
                          className="p-2 border border-slate-200 rounded-lg flex items-center justify-between text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-slate-800 truncate">{f.originalName}</p>
                            <p className="text-[11px] text-slate-400">
                              {f.bucket} · {Math.round(f.sizeBytes / 1024)} KB
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => downloadProtectedFile(f.id, f.originalName)}
                              className="p-1 text-blue-700 hover:bg-blue-50 rounded cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteFile(f.id)}
                              className="p-1 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-semibold text-slate-800 mb-2">
                    Histórico de Alterações
                  </h4>
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-40 overflow-y-auto text-xs">
                    {selectedOrder.history.map((h) => (
                      <div key={h.id} className="p-2">
                        <div className="flex justify-between text-[11px] text-slate-500">
                          <span className="font-semibold text-slate-800">{h.newStatus}</span>
                          <span>{formatDateTimePT(h.createdAt)}</span>
                        </div>
                        {h.notes && <p className="text-slate-600 mt-0.5">{h.notes}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
