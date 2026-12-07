import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Lock, CheckCircle2, Play, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatMZN, formatNumber } from '../lib/format';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../components/ui/Toast';
import { Modal } from '../components/ui/Modal';

const PRODUCTION_AREAS = [
  'Design gráfico',
  'Impressão digital',
  'Recorte de vinil',
  'Personalização de camisetas',
  'Personalização de canecas',
  'Produção de brindes',
  'Letras 2D e 3D',
  'PVC',
  'Acrílico',
  'Backlight',
  'Iluminação LED',
  'Montagem',
  'Acabamento',
];

interface ProductionMaterialRow {
  id: number;
  productId: number;
  productName: string;
  productSku: string;
  unit: string;
  plannedQty: number;
  reservedQty: number;
  consumedQty: number;
  unitCost: number;
  availableStock: number;
  status: string;
}

interface ProductionTaskRow {
  id: number;
  title: string;
  area: string;
  status: string;
}

interface ProductionOrderRow {
  id: number;
  code: string;
  orderId: number;
  area: string;
  status: string;
  plannedCost: number;
  actualCost: number;
  notes: string;
  assignedToName: string;
  order: { id: number; code: string; title: string; status: string; totalAmount: number } | null;
  customer: { id: number; name: string } | null;
  materials: ProductionMaterialRow[];
  tasks: ProductionTaskRow[];
  profitability: {
    revenue: number;
    cost: number;
    estimatedProfit: number;
    marginPct: number;
  };
}

interface OrderOption {
  id: number;
  code: string;
  title: string;
  status: string;
}

interface ProductOption {
  id: number;
  sku: string;
  name: string;
  unit: string;
  availableStock: number;
}

export const ProductionPage: React.FC = () => {
  const { hasRole } = useAuth();
  const { notifySuccess, notifyError } = useToast();

  const [pos, setPos] = useState<ProductionOrderRow[]>([]);
  const [orders, setOrders] = useState<OrderOption[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [areaFilter, setAreaFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [newOrderId, setNewOrderId] = useState(0);
  const [newArea, setNewArea] = useState(PRODUCTION_AREAS[1]);
  const [newNotes, setNewNotes] = useState('');
  const [newMaterials, setNewMaterials] = useState<Array<{ productId: number; plannedQty: number }>>([]);

  const [activePO, setActivePO] = useState<ProductionOrderRow | null>(null);
  const [consumeQtyMap, setConsumeQtyMap] = useState<Record<number, number>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [poRes, ordRes, invRes] = await Promise.all([
        apiFetch<ProductionOrderRow[]>('/api/production'),
        apiFetch<OrderOption[]>('/api/orders'),
        apiFetch<{ products: ProductOption[] }>('/api/inventory'),
      ]);
      setPos(poRes);
      const validOrders = ordRes.filter((o) => o.status !== 'Cancelado' && o.status !== 'Entregue');
      setOrders(validOrders);
      setProducts(invRes.products);
      if (validOrders.length > 0 && newOrderId === 0) {
        setNewOrderId(validOrders[0].id);
      }
      if (activePO) {
        const updated = poRes.find((p) => p.id === activePO.id) || null;
        setActivePO(updated);
      }
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Falha ao carregar produção.');
    } finally {
      setLoading(false);
    }
  }, [notifyError, newOrderId, activePO?.id]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreatePO = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrderId) {
      notifyError('Seleccione uma encomenda.');
      return;
    }
    try {
      await apiFetch('/api/production', {
        method: 'POST',
        body: JSON.stringify({
          orderId: newOrderId,
          area: newArea,
          notes: newNotes,
          materials: newMaterials.filter((m) => m.productId > 0 && m.plannedQty > 0),
        }),
      });
      notifySuccess('Ordem de produção criada.');
      setCreateOpen(false);
      setNewNotes('');
      setNewMaterials([]);
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao criar ordem de produção.');
    }
  };

  const openManagePO = (po: ProductionOrderRow) => {
    setActivePO(po);
    const map: Record<number, number> = {};
    for (const m of po.materials) {
      map[m.id] = m.reservedQty || m.plannedQty;
    }
    setConsumeQtyMap(map);
  };

  const handleReserve = async (poId: number) => {
    try {
      await apiFetch(`/api/production/${poId}/reserve`, { method: 'POST' });
      notifySuccess('Disponibilidade verificada e materiais reservados com sucesso.');
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao reservar materiais.');
    }
  };

  const handleConsume = async (po: ProductionOrderRow, completeNow: boolean) => {
    try {
      const reservedList = po.materials.filter((m) => m.status === 'RESERVADO');
      await apiFetch(`/api/production/${po.id}/consume`, {
        method: 'POST',
        body: JSON.stringify({
          materials: reservedList.map((m) => ({
            materialId: m.id,
            actualQty: consumeQtyMap[m.id] ?? m.reservedQty,
          })),
          completeNow,
        }),
      });
      notifySuccess('Consumo real registado e stock actualizado.');
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao registar consumo.');
    }
  };

  const handleCompletePO = async (poId: number) => {
    try {
      await apiFetch(`/api/production/${poId}/complete`, { method: 'PATCH' });
      notifySuccess('Ordem de produção concluída.');
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao concluir ordem.');
    }
  };

  const handleTaskToggle = async (task: ProductionTaskRow) => {
    const next = task.status === 'CONCLUIDA' ? 'PENDENTE' : 'CONCLUIDA';
    try {
      await apiFetch(`/api/production/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      await load();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao actualizar tarefa.');
    }
  };

  const filtered = areaFilter === 'ALL' ? pos : pos.filter((p) => p.area === areaFilter);
  const canManage = hasRole(['ADMINISTRADOR', 'GERENTE', 'PRODUCAO', 'ARMAZEM', 'DESIGNER']);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <select
          value={areaFilter}
          onChange={(e) => setAreaFilter(e.target.value)}
          className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg bg-white"
        >
          <option value="ALL">Todas as Áreas de Produção</option>
          {PRODUCTION_AREAS.map((area) => (
            <option key={area} value={area}>
              {area}
            </option>
          ))}
        </select>

        {canManage && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Nova Ordem de Produção
          </button>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">OP</th>
                <th className="py-3 px-4">Encomenda / Cliente</th>
                <th className="py-3 px-4">Área Produtiva</th>
                <th className="py-3 px-4">Estado</th>
                <th className="py-3 px-4 text-right">Custo Previsto</th>
                <th className="py-3 px-4 text-right">Custo Real</th>
                <th className="py-3 px-4 text-right">Margem Est.</th>
                <th className="py-3 px-4 text-right">Acções</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-slate-400">
                    A carregar ordens de produção...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-xs text-slate-500">
                    Nenhuma ordem de produção registada.
                  </td>
                </tr>
              ) : (
                filtered.map((po) => (
                  <tr key={po.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono-num text-xs font-semibold text-blue-700">
                      {po.code}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">
                        {po.order?.code} — {po.order?.title}
                      </p>
                      <p className="text-xs text-slate-500">{po.customer?.name}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">{po.area}</td>
                    <td className="py-3 px-4 text-xs font-medium">
                      <span
                        className={
                          po.status === 'CONCLUIDA'
                            ? 'text-emerald-700'
                            : po.status === 'CANCELADA'
                              ? 'text-red-700'
                              : po.status === 'RESERVADO' || po.status === 'EM_EXECUCAO'
                                ? 'text-blue-700'
                                : 'text-amber-700'
                        }
                      >
                        {po.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs">
                      {formatMZN(po.plannedCost)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs font-semibold">
                      {formatMZN(po.actualCost)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs font-semibold text-emerald-700">
                      {po.profitability.marginPct}%
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => openManagePO(po)}
                        className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:border-blue-300 hover:text-blue-700 cursor-pointer"
                      >
                        Gerir Materiais &amp; Tarefas
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Nova Ordem de Produção */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nova Ordem de Produção"
        subtitle="Vincule a ordem a uma encomenda. Se não especificar materiais, o sistema usará a ficha técnica dos serviços."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleCreatePO} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Encomenda *</label>
              <select
                value={newOrderId}
                onChange={(e) => setNewOrderId(Number(e.target.value))}
                required
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              >
                <option value={0}>Seleccionar encomenda...</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.code} — {o.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Área de Produção *
              </label>
              <select
                value={newArea}
                onChange={(e) => setNewArea(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              >
                {PRODUCTION_AREAS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                Materiais Previstos (opcional se usar ficha técnica)
              </span>
              <button
                type="button"
                onClick={() =>
                  setNewMaterials((p) => [
                    ...p,
                    { productId: products[0]?.id || 0, plannedQty: 1 },
                  ])
                }
                className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
              >
                + Adicionar Material
              </button>
            </div>
            {newMaterials.map((m, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-8">
                  <select
                    value={m.productId}
                    onChange={(e) =>
                      setNewMaterials((p) =>
                        p.map((x, i) =>
                          i === idx ? { ...x, productId: Number(e.target.value) } : x
                        )
                      )
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                  >
                    {products.map((pr) => (
                      <option key={pr.id} value={pr.id}>
                        {pr.sku} — {pr.name} (Disp: {formatNumber(pr.availableStock)} {pr.unit})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-3">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={m.plannedQty}
                    onChange={(e) =>
                      setNewMaterials((p) =>
                        p.map((x, i) =>
                          i === idx ? { ...x, plannedQty: Number(e.target.value) || 0 } : x
                        )
                      )
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md tabular-nums"
                  />
                </div>
                <div className="col-span-1 text-right">
                  <button
                    type="button"
                    onClick={() => setNewMaterials((p) => p.filter((_, i) => i !== idx))}
                    className="p-1 text-red-600 hover:bg-red-50 rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Instruções Técnicas
            </label>
            <textarea
              rows={2}
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg cursor-pointer"
            >
              Criar Ordem
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Gestão da Ordem de Produção */}
      <Modal
        open={activePO !== null}
        onClose={() => setActivePO(null)}
        title={activePO ? `${activePO.code} — ${activePO.area}` : 'Ordem de Produção'}
        subtitle={activePO ? `${activePO.order?.code} · ${activePO.customer?.name}` : undefined}
        maxWidthClass="max-w-3xl"
      >
        {activePO && (
          <div className="space-y-6">
            {/* Rentabilidade */}
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="text-[11px] text-slate-500">Valor da Encomenda</p>
                <p className="text-sm font-bold font-mono-num">
                  {formatMZN(activePO.profitability.revenue)}
                </p>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="text-[11px] text-slate-500">Custo de Produção</p>
                <p className="text-sm font-bold font-mono-num text-amber-700">
                  {formatMZN(activePO.profitability.cost)}
                </p>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="text-[11px] text-slate-500">Lucro Estimado ({activePO.profitability.marginPct}%)</p>
                <p className="text-sm font-bold font-mono-num text-emerald-700">
                  {formatMZN(activePO.profitability.estimatedProfit)}
                </p>
              </div>
            </div>

            {/* Fluxo de Materiais (Regra Fundamental) */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h4 className="text-xs font-semibold text-slate-900">
                    Controlo de Materiais (Reserva Obrigatória → Consumo Real)
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Nenhum material pode ser consumido sem verificação prévia e reserva em stock.
                  </p>
                </div>

                {activePO.status === 'PENDENTE' && (
                  <button
                    type="button"
                    onClick={() => handleReserve(activePO.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Verificar &amp; Reservar Materiais
                  </button>
                )}
              </div>

              {activePO.materials.length === 0 ? (
                <p className="text-xs text-slate-400 py-3">
                  Sem materiais listados nesta ordem de produção.
                </p>
              ) : (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2 px-3">Material</th>
                        <th className="py-2 px-3 text-right">Previsto</th>
                        <th className="py-2 px-3 text-right">Reservado</th>
                        <th className="py-2 px-3 text-right">Consumo Real</th>
                        <th className="py-2 px-3">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activePO.materials.map((m) => (
                        <tr key={m.id}>
                          <td className="py-2 px-3">
                            <p className="font-medium text-slate-900">{m.productName}</p>
                            <p className="text-[11px] text-slate-400">
                              Disp. livre: {formatNumber(m.availableStock)} {m.unit}
                            </p>
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num">
                            {formatNumber(m.plannedQty)} {m.unit}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num">
                            {formatNumber(m.reservedQty)} {m.unit}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {m.status === 'RESERVADO' ? (
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={consumeQtyMap[m.id] ?? m.reservedQty}
                                onChange={(e) =>
                                  setConsumeQtyMap((prev) => ({
                                    ...prev,
                                    [m.id]: Number(e.target.value) || 0,
                                  }))
                                }
                                className="w-24 px-2 py-1 text-right border border-blue-300 rounded font-mono-num"
                              />
                            ) : (
                              <span className="font-mono-num">
                                {formatNumber(m.consumedQty)} {m.unit}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 font-medium">
                            <span
                              className={
                                m.status === 'CONSUMIDO'
                                  ? 'text-emerald-700'
                                  : m.status === 'RESERVADO'
                                    ? 'text-blue-700'
                                    : 'text-slate-600'
                              }
                            >
                              {m.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {activePO.materials.some((m) => m.status === 'RESERVADO') && (
                <div className="flex justify-end gap-2 mt-3">
                  <button
                    type="button"
                    onClick={() => handleConsume(activePO, false)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-blue-700 text-blue-700 rounded-lg hover:bg-blue-50 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Confirmar Consumo Real
                  </button>
                  <button
                    type="button"
                    onClick={() => handleConsume(activePO, true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Consumir &amp; Concluir OP
                  </button>
                </div>
              )}
            </div>

            {/* Tarefas */}
            <div>
              <h4 className="text-xs font-semibold text-slate-800 mb-2">Etapas de Execução</h4>
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                {activePO.tasks.map((t) => (
                  <label
                    key={t.id}
                    className="flex items-center justify-between p-2.5 text-xs cursor-pointer hover:bg-slate-50"
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={t.status === 'CONCLUIDA'}
                        onChange={() => handleTaskToggle(t)}
                        className="rounded border-slate-300"
                      />
                      <span
                        className={
                          t.status === 'CONCLUIDA' ? 'line-through text-slate-400' : 'text-slate-800'
                        }
                      >
                        {t.title}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500">{t.status}</span>
                  </label>
                ))}
              </div>
            </div>

            {activePO.status !== 'CONCLUIDA' &&
              activePO.status !== 'CANCELADA' &&
              !activePO.materials.some((m) => m.status === 'RESERVADO') && (
                <div className="flex justify-end pt-2 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => handleCompletePO(activePO.id)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Concluir Ordem de Produção
                  </button>
                </div>
              )}
          </div>
        )}
      </Modal>
    </div>
  );
};
