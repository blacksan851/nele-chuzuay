import React, { useEffect, useState, useCallback } from 'react';
import { Plus, PackageCheck, Trash2, CreditCard } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatDatePT, formatMZN, formatNumber, todayISO } from '../lib/format';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../components/ui/Toast';
import { Modal } from '../components/ui/Modal';

interface SupplierRow {
  id: number;
  code: string;
  name: string;
  contactName: string;
  phone: string;
  email: string;
  nuit: string;
  purchaseCount: number;
  totalBought: number;
  totalPaid: number;
  totalPending: number;
}

interface PurchaseRow {
  id: number;
  code: string;
  invoiceNumber: string;
  purchaseDate: string;
  status: string;
  totalAmount: number;
  paidAmount: number;
  pendingAmount: number;
  supplier: { id: number; name: string } | null;
  items: Array<{
    id: number;
    productName: string;
    productSku: string;
    unit: string;
    quantity: number;
    unitCost: number;
    totalCost: number;
  }>;
}

interface ProductOption {
  id: number;
  sku: string;
  name: string;
  unit: string;
  purchasePrice: number;
}

export const PurchasesPage: React.FC = () => {
  const { hasRole } = useAuth();
  const { notifySuccess, notifyError } = useToast();

  const [tab, setTab] = useState<'purchases' | 'suppliers'>('purchases');
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [supModalOpen, setSupModalOpen] = useState(false);
  const [supForm, setSupForm] = useState({
    name: '',
    contactName: '',
    phone: '',
    whatsapp: '',
    email: '',
    address: '',
    nuit: '',
  });

  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [purForm, setPurForm] = useState({
    supplierId: 0,
    invoiceNumber: '',
    purchaseDate: todayISO(),
    receiveImmediately: false,
    paidAmount: 0,
    paymentMethod: 'Transferência Bancária',
    notes: '',
  });
  const [purItems, setPurItems] = useState<
    Array<{ productId: number; quantity: number; unitCost: number }>
  >([]);

  const [payPurchase, setPayPurchase] = useState<PurchaseRow | null>(null);
  const [payAmt, setPayAmt] = useState(0);
  const [payMethod, setPayMethod] = useState('Transferência Bancária');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, sRes, invRes] = await Promise.all([
        apiFetch<PurchaseRow[]>('/api/purchases'),
        apiFetch<SupplierRow[]>('/api/purchases/suppliers'),
        apiFetch<{ products: ProductOption[] }>('/api/inventory'),
      ]);
      setPurchases(pRes);
      setSuppliers(sRes);
      setProducts(invRes.products);
      if (sRes.length > 0 && purForm.supplierId === 0) {
        setPurForm((prev) => ({ ...prev, supplierId: sRes[0].id }));
      }
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Falha ao carregar compras.');
    } finally {
      setLoading(false);
    }
  }, [notifyError, purForm.supplierId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/purchases/suppliers', {
        method: 'POST',
        body: JSON.stringify(supForm),
      });
      notifySuccess('Fornecedor cadastrado.');
      setSupModalOpen(false);
      setSupForm({ name: '', contactName: '', phone: '', whatsapp: '', email: '', address: '', nuit: '' });
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao criar fornecedor.');
    }
  };

  const openPurchaseModal = () => {
    setPurItems([
      {
        productId: products[0]?.id || 0,
        quantity: 1,
        unitCost: products[0]?.purchasePrice || 0,
      },
    ]);
    setPurchaseModalOpen(true);
  };

  const handleCreatePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    const valid = purItems.filter((i) => i.productId > 0 && i.quantity > 0);
    if (!purForm.supplierId || valid.length === 0) {
      notifyError('Seleccione fornecedor e pelo menos um material.');
      return;
    }
    try {
      await apiFetch('/api/purchases', {
        method: 'POST',
        body: JSON.stringify({ ...purForm, items: valid }),
      });
      notifySuccess('Compra registada com sucesso.');
      setPurchaseModalOpen(false);
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao registar compra.');
    }
  };

  const handleReceive = async (p: PurchaseRow) => {
    try {
      await apiFetch(`/api/purchases/${p.id}/receive`, { method: 'POST' });
      notifySuccess(`Recepção de ${p.code} confirmada. Stock actualizado automaticamente.`);
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao receber compra.');
    }
  };

  const handlePaySupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payPurchase) return;
    try {
      await apiFetch(`/api/purchases/${payPurchase.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({ amount: payAmt, method: payMethod }),
      });
      notifySuccess('Pagamento ao fornecedor registado.');
      setPayPurchase(null);
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao registar pagamento.');
    }
  };

  const purTotal = purItems.reduce((s, i) => s + i.quantity * i.unitCost, 0);
  const canWrite = hasRole(['ADMINISTRADOR', 'GERENTE', 'ARMAZEM', 'FINANCEIRO']);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('purchases')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'purchases' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Compras ({purchases.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('suppliers')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'suppliers' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Fornecedores ({suppliers.length})
          </button>
        </div>

        {canWrite && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setSupModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Novo Fornecedor
            </button>
            <button
              type="button"
              onClick={openPurchaseModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Nova Compra
            </button>
          </div>
        )}
      </div>

      {tab === 'purchases' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Código</th>
                  <th className="py-3 px-4">Fornecedor / Factura</th>
                  <th className="py-3 px-4">Data</th>
                  <th className="py-3 px-4">Materiais</th>
                  <th className="py-3 px-4">Estado</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4 text-right">Pendente</th>
                  <th className="py-3 px-4 text-right">Acções</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-xs text-slate-400">
                      A carregar compras...
                    </td>
                  </tr>
                ) : purchases.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-xs text-slate-500">
                      Nenhuma compra registada.
                    </td>
                  </tr>
                ) : (
                  purchases.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono-num text-xs font-semibold text-blue-700">
                        {p.code}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{p.supplier?.name || '—'}</p>
                        {p.invoiceNumber && (
                          <p className="text-xs text-slate-400">Doc: {p.invoiceNumber}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 tabular-nums">
                        {formatDatePT(p.purchaseDate)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-xs truncate">
                        {p.items
                          .map((i) => `${i.productName} (${formatNumber(i.quantity)} ${i.unit})`)
                          .join(', ')}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <span
                          className={
                            p.status === 'RECEBIDA' ? 'text-emerald-700' : 'text-amber-700'
                          }
                        >
                          {p.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num">
                        {formatMZN(p.totalAmount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num font-semibold text-red-700">
                        {formatMZN(p.pendingAmount)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex gap-1.5">
                          {p.status === 'PENDENTE' && (
                            <button
                              type="button"
                              onClick={() => handleReceive(p)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-emerald-700 text-white rounded hover:bg-emerald-800 cursor-pointer"
                            >
                              <PackageCheck className="w-3.5 h-3.5" />
                              Receber Stock
                            </button>
                          )}
                          {p.pendingAmount > 0.01 && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayPurchase(p);
                                setPayAmt(p.pendingAmount);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded hover:border-blue-300 text-slate-700 cursor-pointer"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              Pagar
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
      )}

      {tab === 'suppliers' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Código</th>
                  <th className="py-3 px-4">Fornecedor</th>
                  <th className="py-3 px-4">Contacto</th>
                  <th className="py-3 px-4">NUIT</th>
                  <th className="py-3 px-4 text-right">Compras</th>
                  <th className="py-3 px-4 text-right">Total Comprado</th>
                  <th className="py-3 px-4 text-right">Pendente</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {suppliers.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono-num text-xs font-semibold text-blue-700">
                      {s.code}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{s.name}</p>
                      {s.contactName && <p className="text-xs text-slate-500">{s.contactName}</p>}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {s.phone}
                      {s.email ? ` · ${s.email}` : ''}
                    </td>
                    <td className="py-3 px-4 font-mono-num text-xs text-slate-600">
                      {s.nuit || '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num">{s.purchaseCount}</td>
                    <td className="py-3 px-4 text-right font-mono-num">
                      {formatMZN(s.totalBought)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold text-red-700">
                      {formatMZN(s.totalPending)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Novo Fornecedor */}
      <Modal
        open={supModalOpen}
        onClose={() => setSupModalOpen(false)}
        title="Novo Fornecedor"
      >
        <form onSubmit={handleCreateSupplier} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Empresa *</label>
              <input
                type="text"
                required
                value={supForm.name}
                onChange={(e) => setSupForm((p) => ({ ...p, name: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Pessoa Contacto</label>
              <input
                type="text"
                value={supForm.contactName}
                onChange={(e) => setSupForm((p) => ({ ...p, contactName: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Telefone *</label>
              <input
                type="text"
                required
                value={supForm.phone}
                onChange={(e) => setSupForm((p) => ({ ...p, phone: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">NUIT</label>
              <input
                type="text"
                value={supForm.nuit}
                onChange={(e) => setSupForm((p) => ({ ...p, nuit: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
            <input
              type="email"
              value={supForm.email}
              onChange={(e) => setSupForm((p) => ({ ...p, email: e.target.value }))}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSupModalOpen(false)}
              className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg cursor-pointer"
            >
              Guardar Fornecedor
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Nova Compra */}
      <Modal
        open={purchaseModalOpen}
        onClose={() => setPurchaseModalOpen(false)}
        title="Registar Compra de Materiais"
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleCreatePurchase} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Fornecedor *</label>
              <select
                value={purForm.supplierId}
                onChange={(e) => setPurForm((p) => ({ ...p, supplierId: Number(e.target.value) }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              >
                <option value={0}>Seleccionar...</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nº Factura</label>
              <input
                type="text"
                value={purForm.invoiceNumber}
                onChange={(e) => setPurForm((p) => ({ ...p, invoiceNumber: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Data</label>
              <input
                type="date"
                value={purForm.purchaseDate}
                onChange={(e) => setPurForm((p) => ({ ...p, purchaseDate: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-xs font-semibold text-slate-700">Materiais Comprados</span>
              <button
                type="button"
                onClick={() =>
                  setPurItems((p) => [
                    ...p,
                    { productId: products[0]?.id || 0, quantity: 1, unitCost: 0 },
                  ])
                }
                className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
              >
                + Adicionar Artigo
              </button>
            </div>
            {purItems.map((item, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-6">
                  <select
                    value={item.productId}
                    onChange={(e) => {
                      const pid = Number(e.target.value);
                      const pr = products.find((x) => x.id === pid);
                      setPurItems((p) =>
                        p.map((x, i) =>
                          i === idx
                            ? { ...x, productId: pid, unitCost: pr?.purchasePrice || x.unitCost }
                            : x
                        )
                      );
                    }}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                  >
                    {products.map((pr) => (
                      <option key={pr.id} value={pr.id}>
                        {pr.sku} — {pr.name} ({pr.unit})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={item.quantity}
                    onChange={(e) =>
                      setPurItems((p) =>
                        p.map((x, i) =>
                          i === idx ? { ...x, quantity: Number(e.target.value) || 0 } : x
                        )
                      )
                    }
                    className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-md tabular-nums"
                  />
                </div>
                <div className="col-span-3">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={item.unitCost}
                    onChange={(e) =>
                      setPurItems((p) =>
                        p.map((x, i) =>
                          i === idx ? { ...x, unitCost: Number(e.target.value) || 0 } : x
                        )
                      )
                    }
                    className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-md tabular-nums"
                    placeholder="Custo Unit."
                  />
                </div>
                <div className="col-span-1 text-right">
                  {purItems.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setPurItems((p) => p.filter((_, i) => i !== idx))}
                      className="p-1 text-red-600 hover:bg-red-50 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={purForm.receiveImmediately}
                onChange={(e) =>
                  setPurForm((p) => ({ ...p, receiveImmediately: e.target.checked }))
                }
                className="rounded border-slate-300"
              />
              Confirmar recepção e dar entrada imediata no stock
            </label>
            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-600 whitespace-nowrap">Valor Pago (MZN):</label>
              <input
                type="number"
                step="0.01"
                min="0"
                max={purTotal}
                value={purForm.paidAmount}
                onChange={(e) =>
                  setPurForm((p) => ({ ...p, paidAmount: Number(e.target.value) || 0 }))
                }
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md tabular-nums"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-200">
            <span className="text-sm font-semibold">
              Total da Compra:{' '}
              <strong className="font-mono-num text-blue-700">{formatMZN(purTotal)}</strong>
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPurchaseModalOpen(false)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg cursor-pointer"
              >
                Registar Compra
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Modal: Pagar Compra */}
      <Modal
        open={payPurchase !== null}
        onClose={() => setPayPurchase(null)}
        title={payPurchase ? `Pagar Compra ${payPurchase.code}` : 'Pagamento'}
      >
        <form onSubmit={handlePaySupplier} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Valor (MZN)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                max={payPurchase?.pendingAmount}
                value={payAmt}
                onChange={(e) => setPayAmt(Number(e.target.value) || 0)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Método</label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              >
                <option>Transferência Bancária</option>
                <option>Numerário</option>
                <option>M-Pesa</option>
                <option>Cheque</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPayPurchase(null)}
              className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg cursor-pointer"
            >
              Confirmar Pagamento
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
