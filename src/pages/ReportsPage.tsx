import React, { useEffect, useState, useCallback } from 'react';
import { FileDown, FileSpreadsheet, RefreshCw } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatMZN, todayISO } from '../lib/format';
import { exportReportExcel, exportReportPDF } from '../lib/documents';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../components/ui/Toast';

const REPORT_TYPES = [
  { id: 'sales_daily', label: 'Vendas Diárias' },
  { id: 'sales_monthly', label: 'Vendas Mensais' },
  { id: 'order_profit', label: 'Lucro por Encomenda' },
  { id: 'expenses', label: 'Despesas' },
  { id: 'customer_debts', label: 'Dívidas de Clientes' },
  { id: 'purchases', label: 'Compras' },
  { id: 'stock_current', label: 'Stock Actual' },
  { id: 'materials_consumed', label: 'Materiais Consumidos' },
  { id: 'top_services', label: 'Serviços Mais Vendidos' },
  { id: 'staff_performance', label: 'Desempenho dos Funcionários' },
  { id: 'overdue_orders', label: 'Encomendas Atrasadas' },
] as const;

const CURRENCY_KEYS = new Set([
  'total_facturado',
  'total_recebido',
  'valor_venda',
  'valor_pago',
  'custo_producao',
  'lucro_bruto',
  'valor',
  'total_pago',
  'saldo_em_divida',
  'total',
  'pago',
  'pendente',
  'custo_medio',
  'valor_em_stock',
  'custo_total',
  'receita_total',
  'volume_vendas',
  'em_divida',
]);

export const ReportsPage: React.FC = () => {
  const { company } = useAuth();
  const { notifyError } = useToast();

  const [reportType, setReportType] = useState<string>('sales_daily');
  const [fromDate, setFromDate] = useState(`${todayISO().slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(todayISO());
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<Record<string, unknown>[]>(
        `/api/reports/${reportType}?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`
      );
      setRows(res);
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Falha ao gerar relatório.');
    } finally {
      setLoading(false);
    }
  }, [reportType, fromDate, toDate, notifyError]);

  useEffect(() => {
    load();
  }, [load]);

  const activeMeta = REPORT_TYPES.find((r) => r.id === reportType);
  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

  const formatHeader = (col: string) =>
    col.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());

  const formatCell = (col: string, val: unknown) => {
    if (val === null || val === undefined || val === '') return '—';
    if (CURRENCY_KEYS.has(col)) return formatMZN(Number(val));
    if (col === 'margem_pct') return `${val}%`;
    return String(val);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={reportType}
            onChange={(e) => setReportType(e.target.value)}
            className="px-3 py-2 text-xs font-semibold border border-slate-200 rounded-lg bg-white text-slate-900"
          >
            {REPORT_TYPES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-2 text-xs">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-200 rounded-lg"
            />
            <span className="text-slate-400">a</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-200 rounded-lg"
            />
          </div>

          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={rows.length === 0}
            onClick={() =>
              exportReportPDF({
                company,
                title: `Relatório: ${activeMeta?.label || reportType}`,
                columns: columns.map(formatHeader),
                rows: rows.map((r) => columns.map((c) => formatCell(c, r[c]))),
                fileName: `NellpChuzuay_${reportType}_${todayISO()}`,
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            Exportar PDF
          </button>
          <button
            type="button"
            disabled={rows.length === 0}
            onClick={() =>
              exportReportExcel({
                sheetName: activeMeta?.label || reportType,
                rows,
                fileName: `NellpChuzuay_${reportType}_${todayISO()}`,
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-emerald-700 text-emerald-700 rounded-lg hover:bg-emerald-50 disabled:opacity-50 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Exportar Excel
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-display font-semibold text-sm text-slate-900">
            {activeMeta?.label}
          </h3>
          <span className="text-xs text-slate-500 tabular-nums">{rows.length} registos</span>
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <p className="py-10 text-center text-xs text-slate-400">A processar relatório...</p>
          ) : rows.length === 0 ? (
            <p className="py-12 text-center text-xs text-slate-500">
              Sem dados para o período e relatório seleccionados.
            </p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  {columns.map((col) => (
                    <th key={col} className="py-3 px-4 whitespace-nowrap">
                      {formatHeader(col)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    {columns.map((col) => (
                      <td
                        key={col}
                        className={`py-2.5 px-4 whitespace-nowrap ${
                          CURRENCY_KEYS.has(col) ? 'font-mono-num font-medium text-slate-900' : 'text-slate-700'
                        }`}
                      >
                        {formatCell(col, r[col])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
