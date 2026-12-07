import React, { useEffect, useState, useCallback } from 'react';
import { Plus, ArrowUpDown, Search, Pencil } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatDateTimePT, formatMZN, formatNumber } from '../lib/format';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../components/ui/Toast';
import { Modal } from '../components/ui/Modal';

const UNITS = [
  'Unidade',
  'Metro',
  'Metro quadrado',
  'Rolo',
  'Chapa',
  'Litro',
  'Quilograma',
  'Pacote',
  'Caixa',
];

interface ProductRow {
  id: number;
  sku: string;
  name: string;
  categoryId: number;
  categoryName: string;
  description: string;
  unit: string;
  currentStock: number;
  minStock: number;
  reservedStock: number;
  availableStock: number;
  purchasePrice: number;
  avgCost: number;
  locationId: number | null;
  locationName: string;
  supplierId: number | null;
  supplierName: string;
  stockState: 'NORMAL' | 'BAIXO' | 'ESGOTADO';
  stockValue: number;
}

interface MovementRow {
  id: number;
  productId: number;
  productName: string;
  productSku: string;
  unit: string;
  type: string;
  quantity: number;
  unitCost: number;
  previousStock: number;
  newStock: number;
  reason: string;
  createdByName: string;
  createdAt: string;
}

interface RefItem {
  id: number;
  name: string;
}

export const InventoryPage: React.FC = () => {
  const { hasRole } = useAuth();
  const { notifySuccess, notifyError } = useToast();

  const [tab, setTab] = useState<'stock' | 'movements'>('stock');
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [categories, setCategories] = useState<RefItem[]>([]);
  const [locations, setLocations] = useState<RefItem[]>([]);
  const [suppliers, setSuppliers] = useState<RefItem[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState(0);
  const [stateFilter, setStateFilter] = useState<'ALL' | 'BAIXO' | 'ESGOTADO'>('ALL');
  const [loading, setLoading] = useState(true);

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductRow | null>(null);
  const [prodForm, setProdForm] = useState({
    sku: '',
    name: '',
    categoryId: 0,
    description: '',
    unit: 'Unidade',
    currentStock: 0,
    minStock: 5,
    purchasePrice: 0,
    supplierId: 0,
    locationId: 0,
  });

  const [moveProduct, setMoveProduct] = useState<ProductRow | null>(null);
  const [moveForm, setMoveForm] = useState({
    type: 'ENTRADA' as 'ENTRADA' | 'SAIDA' | 'AJUSTE' | 'TRANSFERENCIA' | 'DEVOLUCAO',
    quantity: 1,
    unitCost: 0,
    locationToId: 0,
    reason: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [invRes, supRes] = await Promise.all([
        apiFetch<{
          products: ProductRow[];
          categories: RefItem[];
          locations: RefItem[];
          movements: MovementRow[];
        }>('/api/inventory'),
        apiFetch<RefItem[]>('/api/purchases/suppliers'),
      ]);
      setProducts(invRes.products);
      setCategories(invRes.categories);
      setLocations(invRes.locations);
      setMovements(invRes.movements);
      setSuppliers(supRes);
      if (invRes.categories.length > 0 && prodForm.categoryId === 0) {
        setProdForm((p) => ({
          ...p,
          categoryId: invRes.categories[0].id,
          locationId: invRes.locations[0]?.id || 0,
        }));
      }
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Falha ao carregar inventário.');
    } finally {
      setLoading(false);
    }
  }, [notifyError, prodForm.categoryId]);

  useEffect(() => {
    load();
  }, [load]);

  const openCreateProduct = () => {
    setEditingProduct(null);
    setProdForm({
      sku: '',
      name: '',
      categoryId: categories[0]?.id || 0,
      description: '',
      unit: 'Unidade',
      currentStock: 0,
      minStock: 5,
      purchasePrice: 0,
      supplierId: 0,
      locationId: locations[0]?.id || 0,
    });
    setProductModalOpen(true);
  };

  const openEditProduct = (p: ProductRow) => {
    setEditingProduct(p);
    setProdForm({
      sku: p.sku,
      name: p.name,
      categoryId: p.categoryId,
      description: p.description || '',
      unit: p.unit,
      currentStock: p.currentStock,
      minStock: p.minStock,
      purchasePrice: p.purchasePrice,
      supplierId: p.supplierId || 0,
      locationId: p.locationId || 0,
    });
    setProductModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingProduct) {
        await apiFetch(`/api/inventory/products/${editingProduct.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            name: prodForm.name,
            categoryId: prodForm.categoryId,
            description: prodForm.description,
            unit: prodForm.unit,
            minStock: prodForm.minStock,
            purchasePrice: prodForm.purchasePrice,
            supplierId: prodForm.supplierId || null,
            locationId: prodForm.locationId || null,
          }),
        });
        notifySuccess('Material actualizado.');
      } else {
        await apiFetch('/api/inventory/products', {
          method: 'POST',
          body: JSON.stringify({
            ...prodForm,
            supplierId: prodForm.supplierId || null,
            locationId: prodForm.locationId || null,
          }),
        });
        notifySuccess('Artigo cadastrado no stock.');
      }
      setProductModalOpen(false);
      setEditingProduct(null);
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao guardar artigo.');
    }
  };

  const openMovementModal = (p: ProductRow) => {
    setMoveProduct(p);
    setMoveForm({
      type: 'ENTRADA',
      quantity: 1,
      unitCost: p.avgCost || p.purchasePrice,
      locationToId: p.locationId || locations[0]?.id || 0,
      reason: '',
    });
  };

  const handleMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveProduct) return;
    try {
      await apiFetch('/api/inventory/movements', {
        method: 'POST',
        body: JSON.stringify({
          productId: moveProduct.id,
          ...moveForm,
          locationToId: moveForm.locationToId || null,
        }),
      });
      notifySuccess('Movimento de stock registado.');
      setMoveProduct(null);
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro no movimento de stock.');
    }
  };

  const filteredProducts = products.filter((p) => {
    if (categoryFilter && p.categoryId !== categoryFilter) return false;
    if (stateFilter !== 'ALL' && p.stockState !== stateFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return `${p.sku} ${p.name} ${p.categoryName}`.toLowerCase().includes(q);
    }
    return true;
  });

  const canManage = hasRole(['ADMINISTRADOR', 'GERENTE', 'ARMAZEM', 'PRODUCAO']);

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('stock')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'stock' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Inventário Actual ({products.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('movements')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'movements' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Histórico de Movimentos
          </button>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={openCreateProduct}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Novo Material / Artigo
          </button>
        )}
      </div>

      {tab === 'stock' && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Pesquisar SKU ou nome..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(Number(e.target.value))}
              className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
            >
              <option value={0}>Todas as Categorias</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value as 'ALL' | 'BAIXO' | 'ESGOTADO')}
              className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
            >
              <option value="ALL">Todos os Níveis</option>
              <option value="BAIXO">Stock Baixo</option>
              <option value="ESGOTADO">Esgotados</option>
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">SKU</th>
                    <th className="py-3 px-4">Material</th>
                    <th className="py-3 px-4">Categoria / Local</th>
                    <th className="py-3 px-4 text-right">Stock Actual</th>
                    <th className="py-3 px-4 text-right">Reservado</th>
                    <th className="py-3 px-4 text-right">Disponível</th>
                    <th className="py-3 px-4 text-right">Custo Médio</th>
                    <th className="py-3 px-4">Estado</th>
                    <th className="py-3 px-4 text-right">Movimento</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {loading ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-xs text-slate-400">
                        A carregar stock...
                      </td>
                    </tr>
                  ) : filteredProducts.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-xs text-slate-500">
                        Nenhum artigo encontrado no inventário.
                      </td>
                    </tr>
                  ) : (
                    filteredProducts.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono-num text-xs font-semibold text-blue-700">
                          {p.sku}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900">{p.name}</p>
                          <p className="text-xs text-slate-400">Mínimo: {formatNumber(p.minStock)} {p.unit}</p>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          {p.categoryName}
                          {p.locationName ? ` · ${p.locationName}` : ''}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num">
                          {formatNumber(p.currentStock)} {p.unit}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-amber-700">
                          {formatNumber(p.reservedStock)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num font-bold text-slate-900">
                          {formatNumber(p.availableStock)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-xs">
                          {formatMZN(p.avgCost)}
                        </td>
                        <td className="py-3 px-4 text-xs font-semibold">
                          <span
                            className={
                              p.stockState === 'ESGOTADO'
                                ? 'text-red-700'
                                : p.stockState === 'BAIXO'
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                            }
                          >
                            {p.stockState}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {canManage && (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditProduct(p)}
                                title="Editar artigo"
                                className="p-1.5 border border-slate-200 rounded-lg text-slate-600 hover:border-blue-300 hover:text-blue-700 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openMovementModal(p)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:border-blue-300 hover:text-blue-700 cursor-pointer"
                              >
                                <ArrowUpDown className="w-3.5 h-3.5" />
                                Movimentar
                              </button>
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
        </>
      )}

      {tab === 'movements' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Data / Hora</th>
                  <th className="py-3 px-4">Tipo</th>
                  <th className="py-3 px-4">Material</th>
                  <th className="py-3 px-4 text-right">Qtd</th>
                  <th className="py-3 px-4 text-right">Saldo Anterior → Novo</th>
                  <th className="py-3 px-4">Motivo / Origem</th>
                  <th className="py-3 px-4">Utilizador</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {movements.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      Sem movimentos de stock registados.
                    </td>
                  </tr>
                ) : (
                  movements.map((m) => (
                    <tr key={m.id}>
                      <td className="py-2.5 px-4 tabular-nums text-slate-500">
                        {formatDateTimePT(m.createdAt)}
                      </td>
                      <td className="py-2.5 px-4 font-semibold text-blue-700">{m.type}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">
                        {m.productSku} — {m.productName}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-semibold">
                        {formatNumber(m.quantity)} {m.unit}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num text-slate-600">
                        {formatNumber(m.previousStock)} → {formatNumber(m.newStock)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{m.reason}</td>
                      <td className="py-2.5 px-4 text-slate-500">{m.createdByName || 'Sistema'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Novo / Editar Artigo */}
      <Modal
        open={productModalOpen}
        onClose={() => {
          setProductModalOpen(false);
          setEditingProduct(null);
        }}
        title={
          editingProduct
            ? `Editar Material — ${editingProduct.sku}`
            : 'Cadastrar Material / Produto'
        }
      >
        <form onSubmit={handleSaveProduct} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Código SKU *</label>
              <input
                type="text"
                required
                disabled={editingProduct !== null}
                value={prodForm.sku}
                onChange={(e) => setProdForm((p) => ({ ...p, sku: e.target.value }))}
                placeholder="Ex: VIN-BRC-122"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nome *</label>
              <input
                type="text"
                required
                value={prodForm.name}
                onChange={(e) => setProdForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="Ex: Vinil Branco Brilho 1.22m"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Categoria *</label>
              <select
                value={prodForm.categoryId}
                onChange={(e) => setProdForm((p) => ({ ...p, categoryId: Number(e.target.value) }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Unidade de Medida *
              </label>
              <select
                value={prodForm.unit}
                onChange={(e) => setProdForm((p) => ({ ...p, unit: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
            {!editingProduct && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Stock Inicial</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={prodForm.currentStock}
                  onChange={(e) =>
                    setProdForm((p) => ({ ...p, currentStock: Number(e.target.value) || 0 }))
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Stock Mínimo</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={prodForm.minStock}
                onChange={(e) =>
                  setProdForm((p) => ({ ...p, minStock: Number(e.target.value) || 0 }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Preço de Compra (MZN)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={prodForm.purchasePrice}
                onChange={(e) =>
                  setProdForm((p) => ({ ...p, purchasePrice: Number(e.target.value) || 0 }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Localização</label>
              <select
                value={prodForm.locationId}
                onChange={(e) => setProdForm((p) => ({ ...p, locationId: Number(e.target.value) }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              >
                <option value={0}>Nenhuma</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Fornecedor Preferencial
            </label>
            <select
              value={prodForm.supplierId}
              onChange={(e) => setProdForm((p) => ({ ...p, supplierId: Number(e.target.value) }))}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            >
              <option value={0}>Nenhum</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setProductModalOpen(false)}
              className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg cursor-pointer"
            >
              Guardar Artigo
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Movimento de Stock */}
      <Modal
        open={moveProduct !== null}
        onClose={() => setMoveProduct(null)}
        title={moveProduct ? `Movimentar Stock — ${moveProduct.sku}` : 'Movimento'}
        subtitle={
          moveProduct
            ? `${moveProduct.name} · Actual: ${formatNumber(moveProduct.currentStock)} ${moveProduct.unit} (Disponível: ${formatNumber(moveProduct.availableStock)})`
            : undefined
        }
      >
        <form onSubmit={handleMovement} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tipo de Movimento *
              </label>
              <select
                value={moveForm.type}
                onChange={(e) =>
                  setMoveForm((p) => ({
                    ...p,
                    type: e.target.value as
                      | 'ENTRADA'
                      | 'SAIDA'
                      | 'AJUSTE'
                      | 'TRANSFERENCIA'
                      | 'DEVOLUCAO',
                  }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              >
                <option value="ENTRADA">Entrada de Stock</option>
                <option value="SAIDA">Saída de Stock</option>
                <option value="AJUSTE">Ajuste de Inventário (Novo Saldo)</option>
                <option value="TRANSFERENCIA">Transferência Interna</option>
                <option value="DEVOLUCAO">Devolução ao Stock</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {moveForm.type === 'AJUSTE' ? 'Novo Saldo Exacto' : 'Quantidade'} *
              </label>
              <input
                type="number"
                step="0.01"
                min={moveForm.type === 'AJUSTE' ? '0' : '0.01'}
                required
                value={moveForm.quantity}
                onChange={(e) =>
                  setMoveForm((p) => ({ ...p, quantity: Number(e.target.value) || 0 }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
          </div>

          {moveForm.type === 'ENTRADA' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Custo Unitário (MZN)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={moveForm.unitCost}
                onChange={(e) =>
                  setMoveForm((p) => ({ ...p, unitCost: Number(e.target.value) || 0 }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
          )}

          {moveForm.type === 'TRANSFERENCIA' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Localização de Destino
              </label>
              <select
                value={moveForm.locationToId}
                onChange={(e) =>
                  setMoveForm((p) => ({ ...p, locationToId: Number(e.target.value) }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Motivo / Justificativa *
            </label>
            <input
              type="text"
              required
              minLength={3}
              value={moveForm.reason}
              onChange={(e) => setMoveForm((p) => ({ ...p, reason: e.target.value }))}
              placeholder="Ex: Contagem física, reposição ou transferência"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setMoveProduct(null)}
              className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg cursor-pointer"
            >
              Confirmar Movimento
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
