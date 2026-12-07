import React, { useEffect, useState, useCallback } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  Legend,
  AreaChart,
  Area,
} from 'recharts';
import { Calendar, RefreshCw, AlertTriangle, ArrowRight } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatDatePT, formatMZN, formatNumber, todayISO } from '../lib/format';
import { NavSection } from '../components/Layout';
import { useAuth } from '../contexts/AuthContext';

interface DashboardData {
  period: { mode: string; from: string; to: string };
  kpis: {
    vendasDia: number;
    vendasMes: number;
    vendasPeriodo: number;
    totalRecebido: number;
    totalPorReceber: number;
    totalDespesas: number;
    lucroEstimado: number;
    encomendasPendentes: number;
    encomendasProducao: number;
    encomendasConcluidas: number;
    stockBaixo: number;
    materiaisEsgotados: number;
  };
  charts: {
    salesChart: Array<{ date: string; facturado: number; recebido: number }>;
    expensesChart: Array<{ name: string; value: number }>;
    monthlyProfitChart: Array<{ month: string; vendas: number; despesas: number; lucro: number }>;
    topServicesChart: Array<{ name: string; total: number }>;
  };
}

const CHART_COLORS = ['#1D4ED8', '#2563EB', '#0EA5E9', '#0F172A', '#64748B', '#94A3B8'];

function formatAxisMZN(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1).replace('.', ',')} M`;
  }
  if (abs >= 1_000) {
    const k = value / 1_000;
    return `${Number.isInteger(k) ? k : k.toFixed(1).replace('.', ',')} mil`;
  }
  return String(Math.round(value));
}

function splitMoneyParts(value: number | undefined | null): {
  sign: string;
  integer: string;
  decimals: string;
} {
  const num = Number(value || 0);
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  const formatted = new Intl.NumberFormat('pt-MZ', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);
  const sepIndex = formatted.lastIndexOf(',');
  if (sepIndex === -1) {
    return { sign, integer: formatted, decimals: ',00' };
  }
  return {
    sign,
    integer: formatted.slice(0, sepIndex),
    decimals: formatted.slice(sepIndex),
  };
}

const MoneyFigure: React.FC<{
  value: number | undefined | null;
  accentClass?: string;
  size?: 'lg' | 'md';
}> = ({ value, accentClass = 'text-slate-900', size = 'lg' }) => {
  const { sign, integer, decimals } = splitMoneyParts(value);
  return (
    <div className={`font-kpi flex items-baseline flex-wrap gap-x-1 ${accentClass}`}>
      <span
        className={
          size === 'lg'
            ? 'text-2xl sm:text-[27px] font-bold leading-none'
            : 'text-lg sm:text-xl font-bold leading-none'
        }
      >
        {sign}
        {integer}
        <span className={size === 'lg' ? 'text-base font-semibold opacity-60' : 'text-sm font-semibold opacity-60'}>
          {decimals}
        </span>
      </span>
      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
        MZN
      </span>
    </div>
  );
};

interface TooltipPayloadEntry {
  name?: string;
  value?: number;
  color?: string;
}

const DashboardTooltip: React.FC<{
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
}> = ({ active, payload, label }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 shadow-sm text-xs space-y-1.5">
      {label && <p className="font-semibold text-slate-900 pb-1 border-b border-slate-100">{label}</p>}
      {payload.map((entry, idx) => (
        <div key={`${entry.name || idx}`} className="flex items-center justify-between gap-5">
          <span className="text-slate-600 flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-xs shrink-0"
              style={{ backgroundColor: entry.color || '#1D4ED8' }}
            />
            {entry.name}
          </span>
          <span className="font-kpi font-semibold text-slate-900">
            {formatMZN(Number(entry.value || 0))}
          </span>
        </div>
      ))}
    </div>
  );
};

export const DashboardPage: React.FC<{ onNavigate: (s: NavSection) => void }> = ({
  onNavigate,
}) => {
  const { company } = useAuth();
  const [period, setPeriod] = useState<'day' | 'week' | 'month' | 'custom'>('month');
  const [fromDate, setFromDate] = useState(`${todayISO().slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(todayISO());
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs =
        period === 'custom'
          ? `period=custom&from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`
          : `period=${period}`;
      const res = await apiFetch<DashboardData>(`/api/dashboard?${qs}`);
      setData(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar dashboard.');
    } finally {
      setLoading(false);
    }
  }, [period, fromDate, toDate]);

  useEffect(() => {
    load();
  }, [load]);

  const kpis = data?.kpis;
  const chartSalesTotal = (data?.charts.salesChart || []).reduce((s, r) => s + r.facturado, 0);
  const chartReceivedTotal = (data?.charts.salesChart || []).reduce((s, r) => s + r.recebido, 0);
  const chartExpensesTotal = (data?.charts.expensesChart || []).reduce((s, r) => s + r.value, 0);
  const chartTopServicesTotal = (data?.charts.topServicesChart || []).reduce(
    (s, r) => s + r.total,
    0
  );

  const collectionRate =
    kpis && kpis.vendasPeriodo > 0
      ? Math.min(100, Math.round((kpis.totalRecebido / kpis.vendasPeriodo) * 100))
      : null;

  const estimatedMargin =
    kpis && kpis.vendasPeriodo > 0
      ? Math.round((kpis.lucroEstimado / kpis.vendasPeriodo) * 100)
      : null;

  const logoSrc = company?.logoUrl || '/assets/aistudio/image_6d01074a.png';

  return (
    <div className="relative isolate min-h-[calc(100vh-8rem)] space-y-6">
      {/* Fundo decorativo do Dashboard com o logotipo da marca */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 -z-10 overflow-hidden flex items-center justify-center rounded-2xl bg-[radial-gradient(circle_at_center,rgba(29,78,216,0.035),transparent_72%)]"
      >
        <img
          src={logoSrc}
          alt=""
          referrerPolicy="no-referrer"
          className="w-[340px] sm:w-[540px] lg:w-[700px] max-w-[90%] object-contain opacity-[0.075] mix-blend-multiply"
        />
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white/90 backdrop-blur-[2px] border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'day', label: 'Hoje' },
                { id: 'week', label: 'Últimos 7 dias' },
                { id: 'month', label: 'Este Mês' },
                { id: 'custom', label: 'Personalizado' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPeriod(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  period === tab.id
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {data?.period && (
            <span className="text-xs text-slate-500 font-kpi">
              {formatDatePT(data.period.from)} — {formatDatePT(data.period.to)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {period === 'custom' && (
            <div className="flex items-center gap-2 text-xs">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"
              />
              <span className="text-slate-400">até</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"
              />
            </div>
          )}
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Stock Alert Banner if applicable */}
      {kpis && (kpis.stockBaixo > 0 || kpis.materiaisEsgotados > 0) && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-sm text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Atenção de Inventário:{' '}
              <strong className="font-kpi font-bold">{kpis.materiaisEsgotados}</strong> materiais esgotados e{' '}
              <strong className="font-kpi font-bold">{kpis.stockBaixo}</strong> abaixo do stock mínimo.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900 hover:underline whitespace-nowrap cursor-pointer"
          >
            Gerir Stock <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Financial KPI Grid — 3 colunas espaçadas para alinhamento limpo de valores em MZN */}
      <section aria-label="Indicadores Financeiros" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {loading && !kpis
          ? Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="bg-white border border-slate-200 rounded-xl p-5 h-28 animate-pulse" />
            ))
          : [
              {
                label: 'Vendas do Dia',
                value: kpis?.vendasDia,
                subtitle: 'Facturação emitida hoje',
                accent: 'text-slate-900',
              },
              {
                label: 'Vendas do Mês',
                value: kpis?.vendasMes,
                subtitle: 'Acumulado do mês corrente',
                accent: 'text-blue-700',
              },
              {
                label: 'Total Recebido (Período)',
                value: kpis?.totalRecebido,
                subtitle:
                  collectionRate !== null
                    ? `${collectionRate}% da facturação do período recebida`
                    : 'Entradas liquidadas no período',
                accent: 'text-emerald-700',
              },
              {
                label: 'Total por Receber',
                value: kpis?.totalPorReceber,
                subtitle: 'Saldos pendentes de clientes',
                accent: (kpis?.totalPorReceber || 0) > 0 ? 'text-amber-700' : 'text-slate-900',
              },
              {
                label: 'Despesas (Período)',
                value: kpis?.totalDespesas,
                subtitle: 'Custos operacionais registados',
                accent: 'text-red-700',
              },
              {
                label: 'Lucro Estimado',
                value: kpis?.lucroEstimado,
                subtitle:
                  estimatedMargin !== null
                    ? `Margem estimada de ${estimatedMargin}% sobre o período`
                    : 'Vendas menos produção e despesas',
                accent: (kpis?.lucroEstimado || 0) >= 0 ? 'text-blue-700' : 'text-red-700',
              },
            ].map((item) => (
              <div
                key={item.label}
                className="bg-white/90 backdrop-blur-[2px] border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-600">{item.label}</p>
                </div>
                <MoneyFigure value={item.value} accentClass={item.accent} size="lg" />
                <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-100">
                  {item.subtitle}
                </p>
              </div>
            ))}
      </section>

      {/* Operational & Inventory KPI Strip — Bloco unificado com divisores estruturados */}
      <section
        aria-label="Indicadores Operacionais e de Inventário"
        className="bg-white/90 backdrop-blur-[2px] border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display font-semibold text-xs text-slate-700">
            Fluxo de Encomendas &amp; Controlo de Stock
          </h3>
          <span className="text-[11px] text-slate-500">
            Clique em qualquer indicador para abrir o módulo correspondente
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          {[
            {
              label: 'Encomendas Pendentes',
              value: kpis?.encomendasPendentes ?? 0,
              unit: 'pedidos',
              tone: 'text-slate-900',
              hint: 'Ver encomendas',
              action: () => onNavigate('orders'),
            },
            {
              label: 'Em Produção',
              value: kpis?.encomendasProducao ?? 0,
              unit: 'ordens',
              tone: 'text-blue-700',
              hint: 'Abrir produção',
              action: () => onNavigate('production'),
            },
            {
              label: 'Encomendas Concluídas',
              value: kpis?.encomendasConcluidas ?? 0,
              unit: 'entregues',
              tone: 'text-emerald-700',
              hint: 'Consultar histórico',
              action: () => onNavigate('orders'),
            },
            {
              label: 'Stock Baixo',
              value: kpis?.stockBaixo ?? 0,
              unit: 'materiais',
              tone: (kpis?.stockBaixo ?? 0) > 0 ? 'text-amber-700' : 'text-slate-900',
              hint: 'Verificar armazém',
              action: () => onNavigate('inventory'),
            },
            {
              label: 'Materiais Esgotados',
              value: kpis?.materiaisEsgotados ?? 0,
              unit: 'materiais',
              tone: (kpis?.materiaisEsgotados ?? 0) > 0 ? 'text-red-700' : 'text-slate-900',
              hint: 'Repor inventário',
              action: () => onNavigate('inventory'),
            },
          ].map((stat) => (
            <button
              key={stat.label}
              type="button"
              onClick={stat.action}
              className="text-left p-5 hover:bg-slate-50/80 transition-colors cursor-pointer flex flex-col justify-between gap-2.5"
            >
              <p className="text-xs font-medium text-slate-600">{stat.label}</p>
              <div className="flex items-baseline gap-1.5">
                <span className={`font-kpi text-3xl font-bold leading-none ${stat.tone}`}>
                  {formatNumber(stat.value)}
                </span>
                <span className="text-xs text-slate-400 font-medium">{stat.unit}</span>
              </div>
              <span className="text-[11px] font-medium text-blue-700 inline-flex items-center gap-1">
                {stat.hint} <ArrowRight className="w-3 h-3" />
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. Vendas por período */}
        <div className="bg-white/90 backdrop-blur-[2px] border border-slate-200 rounded-xl p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4 pb-3 border-b border-slate-100">
            <div>
              <h3 className="font-display font-semibold text-sm text-slate-900">
                Vendas por Período
              </h3>
              <p className="text-xs text-slate-500">Facturação vs Recebimentos efectivos</p>
            </div>
            <div className="text-right font-kpi text-xs">
              <p className="font-semibold text-blue-700">{formatMZN(chartSalesTotal)}</p>
              <p className="text-[11px] text-emerald-700">
                Recebido: {formatMZN(chartReceivedTotal)}
              </p>
            </div>
          </div>
          <div className="h-64">
            {data && data.charts.salesChart.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.charts.salesChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'Plus Jakarta Sans' }}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={formatAxisMZN}
                    width={58}
                    tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'Plus Jakarta Sans' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<DashboardTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 12, fontFamily: 'DM Sans' }} />
                  <Area
                    type="monotone"
                    dataKey="facturado"
                    name="Facturado"
                    stroke="#1D4ED8"
                    fill="#DBEAFE"
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="recebido"
                    name="Recebido"
                    stroke="#16A34A"
                    fill="#DCFCE7"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                Sem movimentos de vendas registados neste período.
              </div>
            )}
          </div>
        </div>

        {/* 2. Lucro mensal */}
        <div className="bg-white/90 backdrop-blur-[2px] border border-slate-200 rounded-xl p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4 pb-3 border-b border-slate-100">
            <div>
              <h3 className="font-display font-semibold text-sm text-slate-900">
                Lucro Mensal (Últimos 6 Meses)
              </h3>
              <p className="text-xs text-slate-500">Vendas, custos totais e resultado estimado</p>
            </div>
          </div>
          <div className="h-64">
            {data && data.charts.monthlyProfitChart.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.charts.monthlyProfitChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'Plus Jakarta Sans' }}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={formatAxisMZN}
                    width={58}
                    tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'Plus Jakarta Sans' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<DashboardTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 12, fontFamily: 'DM Sans' }} />
                  <Bar dataKey="vendas" name="Vendas" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
                  <Bar
                    dataKey="despesas"
                    name="Custos & Despesas"
                    fill="#94A3B8"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar dataKey="lucro" name="Lucro" fill="#16A34A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                Sem dados mensais disponíveis.
              </div>
            )}
          </div>
        </div>

        {/* 3. Despesas por categoria */}
        <div className="bg-white/90 backdrop-blur-[2px] border border-slate-200 rounded-xl p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4 pb-3 border-b border-slate-100">
            <div>
              <h3 className="font-display font-semibold text-sm text-slate-900">
                Despesas por Categoria
              </h3>
              <p className="text-xs text-slate-500">Distribuição dos custos operacionais</p>
            </div>
            <div className="text-right font-kpi text-xs font-semibold text-red-700">
              {formatMZN(chartExpensesTotal)}
            </div>
          </div>
          {data && data.charts.expensesChart.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
              <div className="sm:col-span-6 h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data.charts.expensesChart}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={82}
                      paddingAngle={2}
                    >
                      {data.charts.expensesChart.map((entry, idx) => (
                        <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip content={<DashboardTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="sm:col-span-6 divide-y divide-slate-100 text-xs">
                {data.charts.expensesChart.map((entry, idx) => {
                  const pct =
                    chartExpensesTotal > 0 ? Math.round((entry.value / chartExpensesTotal) * 100) : 0;
                  return (
                    <div key={entry.name} className="py-2 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                        />
                        <span className="text-slate-700 truncate">{entry.name}</span>
                      </div>
                      <div className="text-right font-kpi shrink-0">
                        <span className="font-semibold text-slate-900">
                          {formatMZN(entry.value)}
                        </span>
                        <span className="ml-1.5 text-[11px] text-slate-400">{pct}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="h-60 flex items-center justify-center text-xs text-slate-400">
              Sem despesas registadas neste período.
            </div>
          )}
        </div>

        {/* 4. Serviços mais vendidos */}
        <div className="bg-white/90 backdrop-blur-[2px] border border-slate-200 rounded-xl p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4 pb-3 border-b border-slate-100">
            <div>
              <h3 className="font-display font-semibold text-sm text-slate-900">
                Serviços Mais Vendidos
              </h3>
              <p className="text-xs text-slate-500">Top serviços por volume de facturação</p>
            </div>
            <div className="text-right font-kpi text-xs font-semibold text-blue-700">
              {formatMZN(chartTopServicesTotal)}
            </div>
          </div>
          <div className="h-60">
            {data && data.charts.topServicesChart.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.charts.topServicesChart} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis
                    type="number"
                    tickFormatter={formatAxisMZN}
                    tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'Plus Jakarta Sans' }}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                  />
                  <YAxis
                    dataKey="name"
                    type="category"
                    width={140}
                    tick={{ fontSize: 11, fill: '#334155', fontFamily: 'DM Sans' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<DashboardTooltip />} />
                  <Bar dataKey="total" name="Facturação" fill="#1D4ED8" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                Ainda não existem itens vendidos neste período.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
