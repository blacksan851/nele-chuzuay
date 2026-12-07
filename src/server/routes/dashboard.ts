import { Router } from 'express';
import { db } from '../../db/index.ts';
import {
  expenseCategories,
  expenses,
  orderItems,
  orders,
  payments,
  products,
  services,
} from '../../db/schema.ts';
import type { AuthRequest } from '../../middleware/auth.ts';
import { addDaysMaputo, round2, todayMaputo } from '../utils.ts';

const router = Router();

router.get('/', async (req: AuthRequest, res) => {
  try {
    const period = String(req.query.period || 'month');
    const today = todayMaputo();
    const monthPrefix = today.slice(0, 7);

    let from = `${monthPrefix}-01`;
    let to = today;

    if (period === 'day') {
      from = today;
      to = today;
    } else if (period === 'week') {
      from = addDaysMaputo(-6);
      to = today;
    } else if (period === 'custom') {
      from = String(req.query.from || `${monthPrefix}-01`);
      to = String(req.query.to || today);
    }

    const [allOrders, allPayments, allExpenses, expCats, allProducts, allItems, allServices] =
      await Promise.all([
        db.select().from(orders),
        db.select().from(payments),
        db.select().from(expenses),
        db.select().from(expenseCategories),
        db.select().from(products),
        db.select().from(orderItems),
        db.select().from(services),
      ]);

    const activeOrders = allOrders.filter((o) => o.status !== 'Cancelado');

    // KPIs principais
    const vendasDia = round2(
      activeOrders
        .filter((o) => o.entryDate === today)
        .reduce((s, o) => s + o.totalAmount, 0)
    );
    const vendasMes = round2(
      activeOrders
        .filter((o) => o.entryDate.startsWith(monthPrefix))
        .reduce((s, o) => s + o.totalAmount, 0)
    );
    const vendasPeriodo = round2(
      activeOrders
        .filter((o) => o.entryDate >= from && o.entryDate <= to)
        .reduce((s, o) => s + o.totalAmount, 0)
    );

    const totalRecebido = round2(
      allPayments
        .filter(
          (p) => p.direction === 'RECEITA' && p.paymentDate >= from && p.paymentDate <= to
        )
        .reduce((s, p) => s + p.amount, 0)
    );

    const totalPorReceber = round2(
      activeOrders.reduce((s, o) => s + Math.max(0, o.totalAmount - o.paidAmount), 0)
    );

    const periodExpenses = allExpenses.filter((e) => e.expenseDate >= from && e.expenseDate <= to);
    const totalDespesas = round2(periodExpenses.reduce((s, e) => s + e.amount, 0));
    const periodProductionCost = round2(
      activeOrders
        .filter((o) => o.entryDate >= from && o.entryDate <= to)
        .reduce((s, o) => s + o.productionCost, 0)
    );
    const lucroEstimado = round2(vendasPeriodo - periodProductionCost - totalDespesas);

    const encomendasPendentes = activeOrders.filter((o) =>
      [
        'Pedido recebido',
        'Orçamento enviado',
        'Aguardando aprovação',
        'Aguardando pagamento',
        'Design em preparação',
        'Aguardando aprovação da arte',
        'Aguardando materiais',
      ].includes(o.status)
    ).length;

    const encomendasProducao = activeOrders.filter((o) =>
      ['Em produção', 'Acabamento', 'Controlo de qualidade', 'Pronto para entrega'].includes(
        o.status
      )
    ).length;

    const encomendasConcluidas = activeOrders.filter((o) => o.status === 'Entregue').length;

    const activeProducts = allProducts.filter((p) => !p.archived);
    const stockBaixo = activeProducts.filter((p) => {
      const avail = p.currentStock - p.reservedStock;
      return avail > 0 && avail <= p.minStock;
    }).length;
    const materiaisEsgotados = activeProducts.filter(
      (p) => p.currentStock - p.reservedStock <= 0
    ).length;

    // Gráfico 1: Vendas por período (agrupado por dia no intervalo seleccionado)
    const salesByDateMap = new Map<string, { facturado: number; recebido: number }>();
    for (const o of activeOrders) {
      if (o.entryDate >= from && o.entryDate <= to) {
        const cur = salesByDateMap.get(o.entryDate) || { facturado: 0, recebido: 0 };
        cur.facturado = round2(cur.facturado + o.totalAmount);
        salesByDateMap.set(o.entryDate, cur);
      }
    }
    for (const p of allPayments) {
      if (p.direction === 'RECEITA' && p.paymentDate >= from && p.paymentDate <= to) {
        const cur = salesByDateMap.get(p.paymentDate) || { facturado: 0, recebido: 0 };
        cur.recebido = round2(cur.recebido + p.amount);
        salesByDateMap.set(p.paymentDate, cur);
      }
    }
    const salesChart = Array.from(salesByDateMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, vals]) => ({
        date: `${date.slice(8, 10)}/${date.slice(5, 7)}`,
        facturado: vals.facturado,
        recebido: vals.recebido,
      }));

    // Gráfico 2: Despesas por categoria
    const catNameMap = new Map(expCats.map((c) => [c.id, c.name]));
    const expCatMap = new Map<string, number>();
    for (const e of periodExpenses) {
      const catName = catNameMap.get(e.categoryId) || 'Outros custos';
      expCatMap.set(catName, round2((expCatMap.get(catName) || 0) + e.amount));
    }
    const expensesChart = Array.from(expCatMap.entries()).map(([name, value]) => ({
      name,
      value,
    }));

    // Gráfico 3: Lucro mensal (últimos 6 meses)
    const monthlyMap = new Map<string, { vendas: number; custos: number; despesas: number }>();
    const baseDate = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(baseDate.getFullYear(), baseDate.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthlyMap.set(key, { vendas: 0, custos: 0, despesas: 0 });
    }
    for (const o of activeOrders) {
      const m = o.entryDate.slice(0, 7);
      if (monthlyMap.has(m)) {
        const cur = monthlyMap.get(m)!;
        cur.vendas = round2(cur.vendas + o.totalAmount);
        cur.custos = round2(cur.custos + o.productionCost);
      }
    }
    for (const e of allExpenses) {
      const m = e.expenseDate.slice(0, 7);
      if (monthlyMap.has(m)) {
        const cur = monthlyMap.get(m)!;
        cur.despesas = round2(cur.despesas + e.amount);
      }
    }
    const monthlyProfitChart = Array.from(monthlyMap.entries()).map(([month, v]) => ({
      month: `${month.slice(5, 7)}/${month.slice(0, 4)}`,
      vendas: v.vendas,
      despesas: round2(v.custos + v.despesas),
      lucro: round2(v.vendas - v.custos - v.despesas),
    }));

    // Gráfico 4: Serviços mais vendidos
    const servNameMap = new Map(allServices.map((s) => [s.id, s.name]));
    const orderStatusMap = new Map(allOrders.map((o) => [o.id, o]));
    const topServicesMap = new Map<string, number>();
    for (const item of allItems) {
      const ord = orderStatusMap.get(item.orderId);
      if (!ord || ord.status === 'Cancelado') continue;
      if (ord.entryDate < from || ord.entryDate > to) continue;
      const label = (item.serviceId && servNameMap.get(item.serviceId)) || item.description;
      topServicesMap.set(label, round2((topServicesMap.get(label) || 0) + item.totalPrice));
    }
    const topServicesChart = Array.from(topServicesMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, total]) => ({ name, total }));

    res.json({
      period: { mode: period, from, to },
      kpis: {
        vendasDia,
        vendasMes,
        vendasPeriodo,
        totalRecebido,
        totalPorReceber,
        totalDespesas,
        lucroEstimado,
        encomendasPendentes,
        encomendasProducao,
        encomendasConcluidas,
        stockBaixo,
        materiaisEsgotados,
      },
      charts: {
        salesChart,
        expensesChart,
        monthlyProfitChart,
        topServicesChart,
      },
    });
  } catch (error) {
    console.error('Erro ao carregar dashboard:', error);
    res.status(500).json({ error: 'Falha ao carregar indicadores do dashboard.' });
  }
});

export default router;
