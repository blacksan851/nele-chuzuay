import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  FileDown,
  MessageCircle,
  Printer,
  Search,
  ShoppingBag,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { buildWhatsAppLink, formatDatePT, formatMZN, formatNumber } from '../lib/format';
import { generateInvoicePDF, generateReceiptPDF } from '../lib/documents';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../components/ui/Toast';
import { NavSection } from '../components/Layout';

interface PendingOrderRow {
  id: number;
  code: string;
  title: string;
  entryDate: string;
  deliveryDeadline: string;
  status: string;
  isDirectSale?: boolean;
  pricingTier?: string;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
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
}

interface OrderCheckoutDetail extends PendingOrderRow {
  description?: string;
  includeDesign?: boolean;
  designFee?: number;
  subtotal: number;
  discountAmount: number;
  paymentTerms: string;
  responsible?: { id: number; fullName: string } | null;
  items: Array<{
    id: number;
    description: string;
    dimensions: string;
    quantity: number;
    unitPrice: number;
    discount: number;
    totalPrice: number;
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
}

interface InvoicePaymentPageProps {
  initialOrderId: number | null;
  onSelectOrder: (orderId: number | null) => void;
  onNavigate: (section: NavSection) => void;
}

const PAYMENT_METHODS = [
  'M-Pesa',
  'e-Mola',
  'Numerário',
  'Transferência Bancária',
  'POS / Cartão',
] as const;

export const InvoicePaymentPage: React.FC<InvoicePaymentPageProps> = ({
  initialOrderId,
  onSelectOrder,
  onNavigate,
}) => {
  const { company, hasRole } = useAuth();
  const { notifySuccess, notifyError } = useToast();

  const [pendingOrders, setPendingOrders] = useState<PendingOrderRow[]>([]);
  const [search, setSearch] = useState('');
  const [loadingList, setLoadingList] = useState(true);

  const [detail, setDetail] = useState<OrderCheckoutDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [method, setMethod] = useState<string>('M-Pesa');
  const [cashTendered, setCashTendered] = useState<number>(0);
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [printingPaymentId, setPrintingPaymentId] = useState<number | null>(null);
  const [printMode, setPrintMode] = useState<'RECEIPT' | 'INVOICE'>('RECEIPT');

  const canPay = hasRole(['ADMINISTRADOR', 'GERENTE', 'FINANCEIRO', 'COMERCIAL']);

  const loadPendingList = useCallback(async () => {
    setLoadingList(true);
    try {
      const rows = await apiFetch<PendingOrderRow[]>('/api/orders');
      setPendingOrders(
        rows.filter((o) => o.status !== 'Cancelado' && Number(o.balanceDue) > 0.01)
      );
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Falha ao carregar facturas pendentes.');
    } finally {
      setLoadingList(false);
    }
  }, [notifyError]);

  const loadOrderDetail = useCallback(
    async (orderId: number) => {
      setLoadingDetail(true);
      try {
        const res = await apiFetch<OrderCheckoutDetail>(`/api/orders/${orderId}`);
        setDetail(res);
        setCashTendered(Number(res.balanceDue || 0));
        setReference('');
        setNotes('');
      } catch (err: unknown) {
        notifyError(err instanceof Error ? err.message : 'Falha ao carregar factura.');
        onSelectOrder(null);
      } finally {
        setLoadingDetail(false);
      }
    },
    [notifyError, onSelectOrder]
  );

  useEffect(() => {
    loadPendingList();
  }, [loadPendingList]);

  useEffect(() => {
    if (initialOrderId) {
      loadOrderDetail(initialOrderId);
    } else {
      setDetail(null);
    }
  }, [initialOrderId, loadOrderDetail]);

  const handleFinalizePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !canPay) return;
    const due = Math.round((Number(detail.balanceDue) + Number.EPSILON) * 100) / 100;
    if (due <= 0.01) return;

    if (method === 'Numerário' && cashTendered + 0.01 < due) {
      notifyError(
        `O valor entregue em numerário (${formatMZN(cashTendered)}) é inferior ao saldo da factura (${formatMZN(due)}).`
      );
      return;
    }

    setSubmitting(true);
    try {
      const paymentType =
        detail.isDirectSale && Number(detail.paidAmount || 0) <= 0.01
          ? 'VENDA_DIRECTA'
          : 'LIQUIDACAO';

      await apiFetch('/api/finance/payments', {
        method: 'POST',
        body: JSON.stringify({
          orderId: detail.id,
          paymentType,
          method,
          amount: due,
          reference: reference.trim(),
          notes:
            notes.trim() ||
            (method === 'Numerário' && cashTendered > due
              ? `Entregue: ${formatMZN(cashTendered)} · Troco: ${formatMZN(cashTendered - due)}`
              : 'Liquidação integral da factura sem saldo pendente'),
          requireFullSettlement: true,
        }),
      });

      notifySuccess(`Factura ${detail.code} paga integralmente sem valores pendentes.`);
      await Promise.all([loadOrderDetail(detail.id), loadPendingList()]);
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao finalizar pagamento.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrintReceipt = (paymentId?: number | null) => {
    setPrintMode('RECEIPT');
    setPrintingPaymentId(paymentId ?? null);
    window.setTimeout(() => {
      window.print();
    }, 60);
  };

  const handlePrintInvoice = () => {
    setPrintMode('INVOICE');
    window.setTimeout(() => {
      window.print();
    }, 60);
  };

  const filteredPending = pendingOrders.filter((o) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${o.code} ${o.title} ${o.customer?.name || ''} ${o.customer?.company || ''}`
      .toLowerCase()
      .includes(q);
  });

  const totalPendingValue = pendingOrders.reduce((s, o) => s + Number(o.balanceDue || 0), 0);

  if (loadingDetail && initialOrderId && !detail) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
        A carregar factura para finalização de pagamento...
      </div>
    );
  }

  // Vista 1: Selecção de Factura Pendente para Finalizar Pagamento
  if (!detail) {
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900">
              Caixa — Finalização de Pagamento de Facturas
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Seleccione uma factura para liquidar o valor total em dívida sem deixar saldos pendentes.
            </p>
          </div>
          <div className="flex items-center gap-6 text-right">
            <div>
              <p className="text-[11px] text-slate-500">Facturas Pendentes</p>
              <p className="font-mono-num font-bold text-base text-slate-900">
                {pendingOrders.length}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Total por Liquidar</p>
              <p className="font-mono-num font-bold text-base text-blue-700">
                {formatMZN(totalPendingValue)}
              </p>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar código da factura, cliente ou serviço..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <button
            type="button"
            onClick={() => onNavigate('sales')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-200 text-slate-700 hover:border-blue-300 hover:text-blue-700 rounded-lg whitespace-nowrap cursor-pointer"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            Nova Venda / Orçamento
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Factura / Documento</th>
                  <th className="py-3 px-4">Cliente</th>
                  <th className="py-3 px-4">Serviço</th>
                  <th className="py-3 px-4">Data</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4 text-right">Já Pago</th>
                  <th className="py-3 px-4 text-right">Saldo a Liquidar</th>
                  <th className="py-3 px-4 text-right">Acção</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {loadingList ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-xs text-slate-400">
                      A carregar facturas pendentes...
                    </td>
                  </tr>
                ) : filteredPending.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center space-y-2">
                      <p className="text-sm font-medium text-slate-700">
                        Todas as facturas estão liquidadas — 0,00 MZN pendente.
                      </p>
                      <p className="text-xs text-slate-500">
                        Crie uma venda directa ou converta um orçamento para efectuar um novo pagamento.
                      </p>
                    </td>
                  </tr>
                ) : (
                  filteredPending.map((o) => (
                    <tr key={o.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono-num text-xs font-semibold text-blue-700 whitespace-nowrap">
                        {o.code}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{o.customer?.name || '—'}</p>
                        <p className="text-xs text-slate-500">{o.customer?.phone || '—'}</p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 max-w-xs truncate">
                        {o.title}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDatePT(o.entryDate)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-slate-900 whitespace-nowrap">
                        {formatMZN(o.totalAmount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-emerald-700 whitespace-nowrap">
                        {formatMZN(o.paidAmount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num font-bold text-red-700 whitespace-nowrap">
                        {formatMZN(o.balanceDue)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSelectOrder(o.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          Finalizar Pagamento
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  const isSettled = Number(detail.balanceDue) <= 0.01;
  const dueAmount = Math.max(0, Math.round((Number(detail.balanceDue) + Number.EPSILON) * 100) / 100);
  const changeDue =
    method === 'Numerário' ? Math.max(0, Math.round((cashTendered - dueAmount) * 100) / 100) : 0;
  const latestPayment = detail.payments[0] || null;
  const appliedDesign =
    detail.includeDesign && Number(detail.designFee || 0) > 0 ? Number(detail.designFee || 0) : 0;

  const activeReceipt =
    (printingPaymentId ? detail.payments.find((p) => p.id === printingPaymentId) : null) ||
    latestPayment;

  // Vista 2: Página Dedicada de Finalização do Pagamento da Factura
  return (
    <>
      <div className="space-y-6 print:hidden">
        {/* Top Bar da Factura */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <button
              type="button"
              onClick={() => onSelectOrder(null)}
              className="mt-0.5 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Facturas Pendentes
            </button>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display font-bold text-base text-slate-900">
                  Factura {detail.code}
                </h2>
                <span className="text-slate-300">·</span>
                <span className="text-xs font-medium text-slate-600">{detail.status}</span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {detail.customer?.name || 'Cliente'}
                {detail.customer?.company ? ` · ${detail.customer.company}` : ''}
                {detail.customer?.phone ? ` · ${detail.customer.phone}` : ''}
                {detail.customer?.nuit ? ` · NUIT ${detail.customer.nuit}` : ''}
                {' · '}
                {detail.pricingTier === 'REVENDEDOR' ? 'Revendedor' : 'Cliente Final'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(latestPayment || isSettled) && (
              <button
                type="button"
                onClick={() => handlePrintReceipt(latestPayment?.id ?? null)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                Imprimir Recibo
              </button>
            )}
            <button
              type="button"
              onClick={handlePrintInvoice}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5 text-slate-700" />
              Imprimir Factura
            </button>
            <button
              type="button"
              onClick={() =>
                generateInvoicePDF({
                  company,
                  code: detail.code,
                  entryDate: detail.entryDate,
                  deliveryDeadline: detail.deliveryDeadline,
                  status: detail.status,
                  paymentTerms: detail.paymentTerms,
                  pricingTier: detail.pricingTier,
                  includeDesign: detail.includeDesign,
                  designFee: detail.designFee,
                  subtotal: detail.subtotal,
                  discountAmount: detail.discountAmount,
                  totalAmount: detail.totalAmount,
                  paidAmount: detail.paidAmount,
                  notes: detail.description,
                  responsibleName: detail.responsible?.fullName,
                  customer: detail.customer,
                  items: detail.items,
                  payments: detail.payments,
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-200 text-slate-700 hover:border-blue-300 hover:text-blue-700 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5 text-blue-700" />
              Factura PDF
            </button>
          </div>
        </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Coluna Esquerda: Itens & Resumo Financeiro da Factura */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <img
                src={company?.logoUrl || '/assets/aistudio/image_6d01074a.png'}
                alt={company?.shortName || 'NELLP CHUZUAY'}
                referrerPolicy="no-referrer"
                className="w-12 h-9 object-contain border border-slate-200 rounded-md bg-white p-0.5 shrink-0"
              />
              <div>
                <h3 className="font-display font-semibold text-sm text-slate-900">
                  Discriminação da Factura
                </h3>
                <p className="text-xs text-slate-500">
                  {detail.title || `Factura ${detail.code}`}
                </p>
              </div>
            </div>
            <span className="text-xs font-mono-num font-semibold text-blue-700">
              {detail.code}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs">
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Facturado A
              </p>
              <p className="font-semibold text-slate-900">
                {detail.customer?.name || 'Cliente'}
                {detail.customer?.code ? (
                  <span className="ml-1.5 font-mono-num text-[11px] font-normal text-slate-500">
                    ({detail.customer.code})
                  </span>
                ) : null}
              </p>
              {detail.customer?.company && (
                <p className="text-slate-600">{detail.customer.company}</p>
              )}
              {detail.customer?.nuit && (
                <p className="text-slate-600 font-mono-num">NUIT: {detail.customer.nuit}</p>
              )}
              {(detail.customer?.phone || detail.customer?.email) && (
                <p className="text-slate-600">
                  {[detail.customer?.phone, detail.customer?.email].filter(Boolean).join(' · ')}
                </p>
              )}
              {detail.customer?.address && (
                <p className="text-slate-500">{detail.customer.address}</p>
              )}
            </div>

            <div className="space-y-1 sm:border-l sm:border-slate-200 sm:pl-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Detalhes da Operação
              </p>
              <p className="text-slate-600 tabular-nums">
                Emissão: <strong className="text-slate-900">{formatDatePT(detail.entryDate)}</strong>
              </p>
              <p className="text-slate-600 tabular-nums">
                Entrega Prevista:{' '}
                <strong className="text-slate-900">
                  {detail.deliveryDeadline ? formatDatePT(detail.deliveryDeadline) : 'A definir'}
                </strong>
              </p>
              <p className="text-slate-600">
                Tabela:{' '}
                <strong className="text-slate-900">
                  {detail.pricingTier === 'REVENDEDOR' ? 'Revendedor' : 'Cliente Final'}
                </strong>
              </p>
              <p className="text-slate-600">
                Condições:{' '}
                <strong className="text-slate-900">
                  {detail.paymentTerms || 'Pronto pagamento'}
                </strong>
              </p>
              {detail.responsible?.fullName && (
                <p className="text-slate-600">
                  Atendimento: <strong className="text-slate-900">{detail.responsible.fullName}</strong>
                </p>
              )}
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-2.5 text-center w-8">#</th>
                  <th className="py-2.5 px-3">Descrição</th>
                  <th className="py-2.5 px-3">Dimensões</th>
                  <th className="py-2.5 px-2.5 text-right">Qtd</th>
                  <th className="py-2.5 px-3 text-right">Preço Unit.</th>
                  <th className="py-2.5 px-2.5 text-right">Desc.</th>
                  <th className="py-2.5 px-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {detail.items.map((item, idx) => (
                  <tr key={item.id}>
                    <td className="py-2.5 px-2.5 text-center font-mono-num text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">{item.description}</td>
                    <td className="py-2.5 px-3 text-slate-500">{item.dimensions || '—'}</td>
                    <td className="py-2.5 px-2.5 text-right font-mono-num">
                      {formatNumber(item.quantity)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num">
                      {formatMZN(item.unitPrice)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono-num text-slate-500">
                      {Number(item.discount) > 0 ? formatMZN(item.discount) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-slate-900">
                      {formatMZN(item.totalPrice)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {detail.description && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 text-xs text-slate-600">
              <span className="font-semibold text-slate-800">Observações: </span>
              {detail.description}
            </div>
          )}

          <div className="border-t border-slate-200 pt-4 space-y-2 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal dos Serviços</span>
              <span className="font-mono-num text-slate-900">{formatMZN(detail.subtotal)}</span>
            </div>
            {appliedDesign > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Taxa de Design</span>
                <span className="font-mono-num text-slate-900">{formatMZN(appliedDesign)}</span>
              </div>
            )}
            {Number(detail.discountAmount) > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Desconto</span>
                <span className="font-mono-num text-slate-900">
                  -{formatMZN(detail.discountAmount)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-sm font-semibold text-slate-900 pt-2 border-t border-slate-100">
              <span>Total da Factura</span>
              <span className="font-mono-num">{formatMZN(detail.totalAmount)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Valor Já Pago</span>
              <span className="font-mono-num font-semibold text-emerald-700">
                {formatMZN(detail.paidAmount)}
              </span>
            </div>
            <div className="flex justify-between text-sm font-bold pt-2 border-t border-slate-100">
              <span className={isSettled ? 'text-emerald-700' : 'text-red-700'}>
                {isSettled ? 'Saldo Pendente' : 'Valor em Dívida a Liquidar'}
              </span>
              <span className={`font-mono-num ${isSettled ? 'text-emerald-700' : 'text-red-700'}`}>
                {formatMZN(dueAmount)}
              </span>
            </div>
          </div>

          {detail.payments.length > 0 && (
            <div className="border-t border-slate-200 pt-4 space-y-2.5">
              <h4 className="text-xs font-semibold text-slate-800">
                Pagamentos Registados ({detail.payments.length})
              </h4>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {detail.payments.map((p) => (
                  <div
                    key={p.id}
                    className="p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-mono-num font-semibold text-slate-900">
                        {p.receiptNumber} · {formatMZN(p.amount)}
                      </p>
                      <p className="text-slate-500">
                        {formatDatePT(p.paymentDate)} · {p.method} · {p.paymentType}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handlePrintReceipt(p.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 rounded hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                      >
                        <Printer className="w-3 h-3 text-slate-700" />
                        Imprimir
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
                            orderCode: detail.code,
                            reference: p.reference,
                            notes: p.notes,
                            customerName: detail.customer?.name || 'Cliente',
                            isProof: false,
                          })
                        }
                        className="px-2.5 py-1 border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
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
                            orderCode: detail.code,
                            reference: p.reference,
                            notes: p.notes,
                            customerName: detail.customer?.name || 'Cliente',
                            isProof: true,
                          })
                        }
                        className="px-2.5 py-1 border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
                      >
                        Comprovativo
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Coluna Direita: Finalização Integral Sem Pendente */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
          {!isSettled ? (
            <form onSubmit={handleFinalizePayment} className="space-y-5">
              <div className="pb-4 border-b border-slate-200">
                <h3 className="font-display font-semibold text-sm text-slate-900">
                  Finalizar Pagamento da Factura
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  O sistema exige a liquidação total do saldo em dívida para fechar esta factura sem deixar nenhum valor pendente.
                </p>
              </div>

              <div className="p-4 bg-blue-50/70 border border-blue-200 rounded-lg flex items-baseline justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-blue-900">Total Obrigatório a Liquidar</p>
                  <p className="text-[11px] text-blue-700 mt-0.5">
                    Liquidação integral (100% do saldo)
                  </p>
                </div>
                <p className="font-mono-num font-bold text-2xl text-blue-700 whitespace-nowrap">
                  {formatMZN(dueAmount)}
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Método de Pagamento *
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {PAYMENT_METHODS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMethod(m)}
                      className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                        method === m
                          ? 'bg-blue-700 border-blue-700 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-blue-300'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              {method === 'Numerário' && (
                <div className="grid grid-cols-2 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Valor Entregue (MZN) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={dueAmount}
                      required
                      value={cashTendered}
                      onChange={(e) => setCashTendered(Number(e.target.value) || 0)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg tabular-nums font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Troco a Devolver
                    </label>
                    <div className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg font-mono-num font-bold text-slate-900">
                      {formatMZN(changeDue)}
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Referência / ID Transacção (opcional)
                </label>
                <input
                  type="text"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="Ex: ID M-Pesa, nº talão ou transferência"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Observações (opcional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Notas de pagamento"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Valor pago agora</span>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {formatMZN(dueAmount)}
                  </span>
                </div>
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Saldo pendente após finalização</span>
                  <span className="font-mono-num">{formatMZN(0)}</span>
                </div>
              </div>

              {canPay ? (
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold bg-blue-700 hover:bg-blue-800 text-white rounded-lg disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  <CreditCard className="w-4 h-4" />
                  {submitting
                    ? 'A finalizar pagamento...'
                    : `Finalizar Pagamento (${formatMZN(dueAmount)})`}
                </button>
              ) : (
                <p className="text-xs text-red-700">
                  O seu perfil não tem permissão para registar recebimentos.
                </p>
              )}
            </form>
          ) : (
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="font-display font-bold text-base text-slate-900">
                      Pagamento Finalizado — Sem Valores Pendentes
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      A factura <strong>{detail.code}</strong> encontra-se liquidada na totalidade ({formatMZN(detail.totalAmount)}).
                    </p>
                  </div>
                </div>
                <img
                  src={company?.logoUrl || '/assets/aistudio/image_6d01074a.png'}
                  alt={company?.shortName || 'NELLP CHUZUAY'}
                  referrerPolicy="no-referrer"
                  className="w-14 h-10 object-contain border border-slate-200 rounded-md bg-white p-0.5 shrink-0"
                />
              </div>

              <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-lg space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-emerald-900">Total Facturado</span>
                  <span className="font-mono-num font-semibold text-emerald-950">
                    {formatMZN(detail.totalAmount)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-emerald-900">Total Pago</span>
                  <span className="font-mono-num font-semibold text-emerald-950">
                    {formatMZN(detail.paidAmount)}
                  </span>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-emerald-200 font-bold text-emerald-800">
                  <span>Saldo Pendente</span>
                  <span className="font-mono-num">{formatMZN(0)}</span>
                </div>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => handlePrintReceipt(latestPayment?.id ?? null)}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-4 h-4" />
                  Imprimir Recibo
                </button>

                {latestPayment && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        generateReceiptPDF({
                          company,
                          receiptNumber: latestPayment.receiptNumber,
                          paymentDate: latestPayment.paymentDate,
                          amount: latestPayment.amount,
                          method: latestPayment.method,
                          paymentType: latestPayment.paymentType,
                          orderCode: detail.code,
                          reference: latestPayment.reference,
                          notes: latestPayment.notes,
                          customerName: detail.customer?.name || 'Cliente',
                          isProof: false,
                        })
                      }
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      Recibo PDF
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        generateReceiptPDF({
                          company,
                          receiptNumber: latestPayment.receiptNumber,
                          paymentDate: latestPayment.paymentDate,
                          amount: latestPayment.amount,
                          method: latestPayment.method,
                          paymentType: latestPayment.paymentType,
                          orderCode: detail.code,
                          reference: latestPayment.reference,
                          notes: latestPayment.notes,
                          customerName: detail.customer?.name || 'Cliente',
                          isProof: true,
                        })
                      }
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 text-slate-700 hover:border-blue-300 hover:text-blue-700 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      Comprovativo PDF
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <a
                  href={buildWhatsAppLink(
                    detail.customer?.whatsapp || detail.customer?.phone,
                    `Olá ${detail.customer?.name || ''}, confirmamos o pagamento integral da factura ${detail.code} no valor de ${formatMZN(detail.totalAmount)} junto da NELLP CHUZUAY. Saldo pendente: 0,00 MZN.`
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-emerald-200 text-emerald-700 hover:bg-emerald-50 rounded-lg whitespace-nowrap"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  WhatsApp
                </a>
                <button
                  type="button"
                  onClick={() => onSelectOrder(null)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  Outras Facturas ({pendingOrders.length})
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      </div>

      {/* Documento Formatado para Impressão Nativa do Navegador */}
      <article className="hidden print:block bg-white text-slate-900 max-w-[780px] mx-auto space-y-5">
        <div className="flex items-start justify-between gap-6 pb-4 border-b-2 border-blue-700">
          <div className="flex items-start gap-3.5">
            <img
              src={company?.logoUrl || '/assets/aistudio/image_6d01074a.png'}
              alt={company?.shortName || 'NELLP CHUZUAY'}
              referrerPolicy="no-referrer"
              className="w-20 h-14 object-contain border border-slate-200 rounded-lg bg-white p-1"
            />
            <div>
              <h1 className="font-display font-bold text-lg text-blue-700">
                {company?.name || 'NELLP CHUZUAY – GRÁFICA & PUBLICIDADE'}
              </h1>
              <p className="text-xs text-slate-600 mt-0.5">
                {[company?.address || 'Maputo, Moçambique', company?.city].filter(Boolean).join(' · ')}
              </p>
              <p className="text-xs text-slate-600">
                {[
                  company?.nuit ? `NUIT: ${company.nuit}` : null,
                  company?.phone ? `Tel: ${company.phone}` : null,
                  company?.whatsapp ? `WhatsApp: ${company.whatsapp}` : null,
                  company?.email ? `Email: ${company.email}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>

          {printMode === 'INVOICE' ? (
            <div className="border border-blue-200 bg-slate-50 rounded-lg px-4 py-2.5 text-right shrink-0">
              <p className="font-display font-bold text-sm text-blue-700">FACTURA COMERCIAL</p>
              <p className="font-mono-num font-bold text-sm text-slate-900 mt-0.5">{detail.code}</p>
              <p className="text-[11px] font-semibold mt-1 text-slate-700">
                {isSettled
                  ? 'LIQUIDADA'
                  : Number(detail.paidAmount) > 0
                    ? 'PARCIALMENTE PAGA'
                    : 'PENDENTE'}
              </p>
            </div>
          ) : (
            <div className="text-right shrink-0">
              <p className="font-display font-bold text-base text-slate-900">RECIBO DE PAGAMENTO</p>
              <p className="font-mono-num font-bold text-sm text-blue-700 mt-0.5">
                {activeReceipt?.receiptNumber || detail.code}
              </p>
              <p className="text-xs text-slate-600 mt-1 tabular-nums">
                Emissão: {formatDatePT(activeReceipt?.paymentDate || detail.entryDate)}
              </p>
            </div>
          )}
        </div>

        {printMode === 'INVOICE' ? (
          <>
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div className="border border-slate-200 rounded-lg p-3.5 space-y-1">
                <p className="font-semibold text-[11px] uppercase tracking-wide text-slate-500">
                  FACTURADO A
                </p>
                <p className="font-semibold text-sm text-slate-900">
                  {detail.customer?.name || 'Cliente'}
                  {detail.customer?.code ? (
                    <span className="ml-1.5 text-xs font-mono-num font-normal text-slate-500">
                      ({detail.customer.code})
                    </span>
                  ) : null}
                </p>
                {detail.customer?.company && (
                  <p className="text-slate-700">{detail.customer.company}</p>
                )}
                {detail.customer?.nuit && (
                  <p className="text-slate-700 font-mono-num">NUIT: {detail.customer.nuit}</p>
                )}
                {(detail.customer?.phone || detail.customer?.email) && (
                  <p className="text-slate-700">
                    {[
                      detail.customer?.phone ? `Tel: ${detail.customer.phone}` : null,
                      detail.customer?.email || null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
                {detail.customer?.address && (
                  <p className="text-slate-600">{detail.customer.address}</p>
                )}
              </div>

              <div className="border border-slate-200 rounded-lg p-3.5 space-y-1">
                <p className="font-semibold text-[11px] uppercase tracking-wide text-slate-500">
                  DETALHES DA OPERAÇÃO
                </p>
                <p className="text-slate-700 tabular-nums">
                  Data de Emissão:{' '}
                  <strong className="text-slate-900">{formatDatePT(detail.entryDate)}</strong>
                </p>
                <p className="text-slate-700 tabular-nums">
                  Entrega Prevista:{' '}
                  <strong className="text-slate-900">
                    {detail.deliveryDeadline ? formatDatePT(detail.deliveryDeadline) : 'A definir'}
                  </strong>
                </p>
                <p className="text-slate-700">
                  Tabela:{' '}
                  <strong className="text-slate-900">
                    {detail.pricingTier === 'REVENDEDOR' ? 'Revendedor' : 'Cliente Final'}
                  </strong>
                </p>
                <p className="text-slate-700">
                  Estado: <strong className="text-slate-900">{detail.status}</strong>
                </p>
                {detail.responsible?.fullName && (
                  <p className="text-slate-700">
                    Atendido por: <strong className="text-slate-900">{detail.responsible.fullName}</strong>
                  </p>
                )}
              </div>
            </div>

            <div>
              <table className="w-full text-xs text-left border-collapse border border-slate-200">
                <thead>
                  <tr className="bg-blue-700 text-white">
                    <th className="py-2 px-2.5 text-center w-8">#</th>
                    <th className="py-2 px-3">Descrição do Serviço / Produto</th>
                    <th className="py-2 px-3">Dimensões</th>
                    <th className="py-2 px-2.5 text-right">Qtd / m²</th>
                    <th className="py-2 px-3 text-right">Preço Unit.</th>
                    <th className="py-2 px-2.5 text-right">Desconto</th>
                    <th className="py-2 px-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {detail.items.map((item, idx) => (
                    <tr key={item.id} className={idx % 2 === 1 ? 'bg-slate-50' : ''}>
                      <td className="py-2 px-2.5 text-center font-mono-num text-slate-600">
                        {idx + 1}
                      </td>
                      <td className="py-2 px-3 font-medium text-slate-900">{item.description}</td>
                      <td className="py-2 px-3 text-slate-600">{item.dimensions || '—'}</td>
                      <td className="py-2 px-2.5 text-right font-mono-num">
                        {formatNumber(item.quantity)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-num">
                        {formatMZN(item.unitPrice)}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono-num">
                        {Number(item.discount) > 0 ? formatMZN(item.discount) : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-num font-semibold text-slate-900">
                        {formatMZN(item.totalPrice)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-12 gap-5 pt-1">
              <div className="col-span-7 space-y-3 text-xs">
                <div>
                  <p className="font-semibold text-slate-800">Condições de Pagamento</p>
                  <p className="text-slate-600 mt-0.5">
                    {detail.paymentTerms || '50% na adjudicação, 50% na entrega.'}
                  </p>
                </div>
                {detail.description && (
                  <div>
                    <p className="font-semibold text-slate-800">Observações</p>
                    <p className="text-slate-600 mt-0.5">{detail.description}</p>
                  </div>
                )}
                {detail.payments.length > 0 && (
                  <div>
                    <p className="font-semibold text-slate-800 mb-1">Pagamentos Associados</p>
                    <div className="space-y-1 text-slate-600">
                      {detail.payments.slice(0, 5).map((p) => (
                        <p key={p.id} className="font-mono-num">
                          • {p.receiptNumber} · {formatDatePT(p.paymentDate)} · {p.method} ·{' '}
                          {formatMZN(p.amount)}
                        </p>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="col-span-5 border border-slate-200 rounded-lg p-3.5 space-y-1.5 text-xs bg-slate-50">
                <p className="font-semibold text-slate-800 pb-1 border-b border-slate-200">
                  Resumo Financeiro
                </p>
                <div className="flex justify-between">
                  <span className="text-slate-600">Subtotal Serviços:</span>
                  <span className="font-mono-num">{formatMZN(detail.subtotal)}</span>
                </div>
                {appliedDesign > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">Taxa de Design:</span>
                    <span className="font-mono-num">{formatMZN(appliedDesign)}</span>
                  </div>
                )}
                {Number(detail.discountAmount) > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">Desconto Global:</span>
                    <span className="font-mono-num">-{formatMZN(detail.discountAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-1.5 border-t border-slate-200 font-bold text-sm text-blue-700">
                  <span>TOTAL FACTURA:</span>
                  <span className="font-mono-num">{formatMZN(detail.totalAmount)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Valor Pago:</span>
                  <span className="font-mono-num font-semibold text-emerald-700">
                    {formatMZN(detail.paidAmount)}
                  </span>
                </div>
                <div className="flex justify-between pt-1 border-t border-slate-200 font-bold">
                  <span className={dueAmount > 0.01 ? 'text-red-700' : 'text-emerald-700'}>
                    Saldo em Dívida:
                  </span>
                  <span
                    className={`font-mono-num ${dueAmount > 0.01 ? 'text-red-700' : 'text-emerald-700'}`}
                  >
                    {formatMZN(dueAmount)}
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-8 grid grid-cols-2 gap-12 text-xs text-slate-600">
              <div>
                <div className="border-b border-slate-400 mb-1.5 h-8" />
                <p>Emitido por / Carimbo Autorizado</p>
              </div>
              <div>
                <div className="border-b border-slate-400 mb-1.5 h-8" />
                <p>Recebido por / Assinatura do Cliente</p>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 text-center pt-2 border-t border-slate-200">
              {company?.name || 'NELLP CHUZUAY – GRÁFICA & PUBLICIDADE'} · Documento processado em{' '}
              {company?.currency || 'MZN'}
            </p>
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-6 text-xs border-b border-slate-200 pb-4">
              <div className="space-y-1">
                <p className="font-semibold text-slate-500">DADOS DO CLIENTE</p>
                <p className="font-semibold text-sm text-slate-900">
                  {detail.customer?.name || 'Cliente'}
                </p>
                {detail.customer?.company && (
                  <p className="text-slate-700">{detail.customer.company}</p>
                )}
                {detail.customer?.nuit && (
                  <p className="text-slate-700 font-mono-num">NUIT: {detail.customer.nuit}</p>
                )}
                {detail.customer?.phone && (
                  <p className="text-slate-700">Tel: {detail.customer.phone}</p>
                )}
              </div>

              <div className="space-y-1 text-right">
                <p className="font-semibold text-slate-500">REFERÊNCIA DA VENDA</p>
                <p className="font-mono-num font-semibold text-sm text-slate-900">
                  Factura {detail.code}
                </p>
                <p className="text-slate-700 tabular-nums">
                  Data da Venda: {formatDatePT(detail.entryDate)}
                </p>
                <p className="text-slate-700">
                  Tabela: {detail.pricingTier === 'REVENDEDOR' ? 'Revendedor' : 'Cliente Final'}
                </p>
                <p className="text-slate-700">Estado: {detail.status}</p>
              </div>
            </div>

            <div>
              <table className="w-full text-xs text-left border-collapse border border-slate-200">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <th className="py-2 px-3">Descrição do Serviço / Produto</th>
                    <th className="py-2 px-3">Dimensões</th>
                    <th className="py-2 px-3 text-right">Qtd</th>
                    <th className="py-2 px-3 text-right">Preço Unit.</th>
                    <th className="py-2 px-3 text-right">Desconto</th>
                    <th className="py-2 px-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {detail.items.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2 px-3 font-medium text-slate-900">{item.description}</td>
                      <td className="py-2 px-3 text-slate-600">{item.dimensions || '—'}</td>
                      <td className="py-2 px-3 text-right font-mono-num">
                        {formatNumber(item.quantity)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-num">
                        {formatMZN(item.unitPrice)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-num">
                        {formatMZN(item.discount)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-num font-semibold text-slate-900">
                        {formatMZN(item.totalPrice)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-2 gap-6 pt-2">
              <div className="p-4 border border-slate-200 rounded-lg space-y-1.5 text-xs">
                <p className="font-semibold text-slate-700 pb-1 border-b border-slate-200">
                  Detalhes do Pagamento
                </p>
                {activeReceipt ? (
                  <>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Recibo Nº:</span>
                      <span className="font-mono-num font-semibold">{activeReceipt.receiptNumber}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Data:</span>
                      <span className="tabular-nums">{formatDatePT(activeReceipt.paymentDate)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Método:</span>
                      <span>{activeReceipt.method}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Modalidade:</span>
                      <span>{activeReceipt.paymentType}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Valor Pago neste Recibo:</span>
                      <span className="font-mono-num font-bold text-blue-700">
                        {formatMZN(activeReceipt.amount)}
                      </span>
                    </div>
                    {activeReceipt.reference && (
                      <div className="flex justify-between">
                        <span className="text-slate-600">Referência:</span>
                        <span className="font-mono-num">{activeReceipt.reference}</span>
                      </div>
                    )}
                    {activeReceipt.notes && (
                      <p className="text-slate-600 pt-1">Obs: {activeReceipt.notes}</p>
                    )}
                  </>
                ) : (
                  <p className="text-slate-600">
                    Factura liquidada ({formatMZN(detail.paidAmount)}).
                  </p>
                )}
              </div>

              <div className="p-4 border border-slate-200 rounded-lg space-y-1.5 text-xs">
                <p className="font-semibold text-slate-700 pb-1 border-b border-slate-200">
                  Resumo Financeiro da Factura
                </p>
                <div className="flex justify-between">
                  <span className="text-slate-600">Subtotal Serviços:</span>
                  <span className="font-mono-num">{formatMZN(detail.subtotal)}</span>
                </div>
                {appliedDesign > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">Taxa de Design:</span>
                    <span className="font-mono-num">{formatMZN(appliedDesign)}</span>
                  </div>
                )}
                {Number(detail.discountAmount) > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">Desconto Global:</span>
                    <span className="font-mono-num">-{formatMZN(detail.discountAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-1.5 border-t border-slate-200 font-semibold text-sm">
                  <span>Total da Factura:</span>
                  <span className="font-mono-num">{formatMZN(detail.totalAmount)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Total Liquidado:</span>
                  <span className="font-mono-num font-semibold">{formatMZN(detail.paidAmount)}</span>
                </div>
                <div className="flex justify-between pt-1 border-t border-slate-200 font-bold">
                  <span>Saldo Pendente:</span>
                  <span className="font-mono-num">{formatMZN(dueAmount)}</span>
                </div>
              </div>
            </div>

            <div className="pt-8 flex items-end justify-between text-xs text-slate-600">
              <div>
                <div className="w-56 border-b border-slate-400 mb-1.5 h-8" />
                <p>Assinatura e Carimbo Autorizado</p>
              </div>
              <p className="text-right">
                {company?.shortName || 'NELLP CHUZUAY'} · Moeda: Metical (MZN)
              </p>
            </div>
          </>
        )}
      </article>
    </>
  );
};
