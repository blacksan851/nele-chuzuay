import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  FileSpreadsheet,
  ShoppingCart,
  Users,
  ClipboardList,
  Factory,
  Boxes,
  Truck,
  Wallet,
  BarChart3,
  UserCog,
  Bell,
  Search,
  LogOut,
  Menu,
  X,
  CheckCheck,
  CreditCard,
} from 'lucide-react';
import { AppRole, useAuth } from '../contexts/AuthContext';
import { apiFetch } from '../lib/api';
import { formatDateTimePT } from '../lib/format';

export type NavSection =
  | 'dashboard'
  | 'sales'
  | 'customers'
  | 'orders'
  | 'production'
  | 'inventory'
  | 'purchases'
  | 'finance'
  | 'checkout'
  | 'reports'
  | 'staff';

interface NavItem {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: AppRole[];
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
    roles: ['ADMINISTRADOR', 'GERENTE', 'COMERCIAL', 'DESIGNER', 'PRODUCAO', 'FINANCEIRO', 'ARMAZEM'],
  },
  {
    id: 'sales',
    label: 'Vendas & Orçamentos',
    icon: FileSpreadsheet,
    roles: ['ADMINISTRADOR', 'GERENTE', 'COMERCIAL'],
  },
  {
    id: 'customers',
    label: 'Clientes',
    icon: Users,
    roles: ['ADMINISTRADOR', 'GERENTE', 'COMERCIAL', 'FINANCEIRO'],
  },
  {
    id: 'orders',
    label: 'Encomendas',
    icon: ClipboardList,
    roles: ['ADMINISTRADOR', 'GERENTE', 'COMERCIAL', 'DESIGNER', 'PRODUCAO', 'FINANCEIRO'],
  },
  {
    id: 'production',
    label: 'Produção Gráfica',
    icon: Factory,
    roles: ['ADMINISTRADOR', 'GERENTE', 'PRODUCAO', 'DESIGNER'],
  },
  {
    id: 'inventory',
    label: 'Stock & Inventário',
    icon: Boxes,
    roles: ['ADMINISTRADOR', 'GERENTE', 'ARMAZEM', 'PRODUCAO'],
  },
  {
    id: 'purchases',
    label: 'Compras & Fornecedores',
    icon: Truck,
    roles: ['ADMINISTRADOR', 'GERENTE', 'ARMAZEM', 'FINANCEIRO'],
  },
  {
    id: 'finance',
    label: 'Financeiro & Caixa',
    icon: Wallet,
    roles: ['ADMINISTRADOR', 'GERENTE', 'FINANCEIRO'],
  },
  {
    id: 'checkout',
    label: 'Pagamento de Facturas',
    icon: CreditCard,
    roles: ['ADMINISTRADOR', 'GERENTE', 'COMERCIAL', 'FINANCEIRO'],
  },
  {
    id: 'reports',
    label: 'Relatórios',
    icon: BarChart3,
    roles: ['ADMINISTRADOR', 'GERENTE', 'FINANCEIRO', 'COMERCIAL', 'ARMAZEM'],
  },
  {
    id: 'staff',
    label: 'Equipa & Empresa',
    icon: UserCog,
    roles: ['ADMINISTRADOR', 'GERENTE'],
  },
];

interface NotificationRow {
  id: number;
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  createdAt: string;
}

interface SearchResults {
  customers: Array<{ id: number; code: string; name: string; company: string }>;
  orders: Array<{ id: number; code: string; title: string; status: string }>;
  products: Array<{ id: number; sku: string; name: string }>;
  services: Array<{ id: number; code: string; name: string }>;
}

interface LayoutProps {
  active: NavSection;
  onNavigate: (section: NavSection) => void;
  onQuickSale?: () => void;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({ active, onNavigate, onQuickSale, children }) => {
  const { profile, company, unreadNotifications, signOut, refreshProfile, hasRole } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);

  const visibleNav = NAV_ITEMS.filter((item) => hasRole(item.roles));

  const loadNotifications = async () => {
    try {
      const rows = await apiFetch<NotificationRow[]>('/api/notifications');
      setNotifications(rows);
    } catch {
      // ignore silently
    }
  };

  useEffect(() => {
    if (notifOpen) {
      loadNotifications();
    }
  }, [notifOpen]);

  useEffect(() => {
    const trimmed = searchTerm.trim();
    if (trimmed.length < 2) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch<SearchResults>(`/api/search?q=${encodeURIComponent(trimmed)}`);
        setSearchResults(res);
      } catch {
        setSearchResults(null);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const markAllRead = async () => {
    await apiFetch('/api/notifications/read-all', { method: 'POST' });
    await loadNotifications();
    await refreshProfile();
  };

  const markOneRead = async (id: number) => {
    await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
    await loadNotifications();
    await refreshProfile();
  };

  const activeTitle = NAV_ITEMS.find((i) => i.id === active)?.label || 'Dashboard';

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {!logoError ? (
              <img
                src={company?.logoUrl || '/assets/aistudio/image_6d01074a.png'}
                alt="Nellp Chuzuay"
                referrerPolicy="no-referrer"
                onError={() => setLogoError(true)}
                className="w-12 h-9 rounded-lg object-contain border border-slate-200 bg-white p-0.5 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-lg bg-blue-700 text-white flex items-center justify-center font-display font-bold text-sm shrink-0">
                NC
              </div>
            )}
            <div className="min-w-0">
              <p className="font-display font-bold text-sm text-slate-900 truncate">
                {company?.shortName || 'NELLP CHUZUAY'}
              </p>
              <p className="text-[11px] text-slate-500 truncate">Gráfica &amp; Publicidade</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 rounded-md text-slate-500 hover:bg-slate-100"
            aria-label="Fechar menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onNavigate(item.id);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 truncate">{profile?.fullName}</p>
              <p className="text-[11px] text-slate-500 truncate">{profile?.role}</p>
            </div>
            <button
              type="button"
              onClick={signOut}
              title="Terminar sessão"
              className="p-2 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0 cursor-pointer"
              aria-label="Terminar sessão"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline">ERP</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-slate-900 truncate">{activeTitle}</h1>
            </div>
          </div>

          {/* Global Search */}
          <div className="relative flex-1 max-w-md hidden md:block">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Pesquisar cliente, encomenda, SKU..."
              className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-700 focus:bg-white"
            />
            {searchResults && (
              <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg p-3 z-50 max-h-80 overflow-y-auto">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-slate-500">Resultados rápidos</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm('');
                      setSearchResults(null);
                    }}
                    className="text-xs text-slate-400 hover:text-slate-700"
                  >
                    Fechar
                  </button>
                </div>
                {searchResults.customers.length === 0 &&
                searchResults.orders.length === 0 &&
                searchResults.products.length === 0 &&
                searchResults.services.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">Nenhum registo encontrado.</p>
                ) : (
                  <div className="space-y-2 text-xs">
                    {searchResults.customers.map((c) => (
                      <button
                        key={`c-${c.id}`}
                        type="button"
                        onClick={() => {
                          onNavigate('customers');
                          setSearchTerm('');
                          setSearchResults(null);
                        }}
                        className="w-full text-left px-2 py-1.5 rounded hover:bg-slate-50 flex justify-between"
                      >
                        <span className="font-medium text-slate-800">{c.name}</span>
                        <span className="text-slate-400">Cliente · {c.code}</span>
                      </button>
                    ))}
                    {searchResults.orders.map((o) => (
                      <button
                        key={`o-${o.id}`}
                        type="button"
                        onClick={() => {
                          onNavigate('orders');
                          setSearchTerm('');
                          setSearchResults(null);
                        }}
                        className="w-full text-left px-2 py-1.5 rounded hover:bg-slate-50 flex justify-between"
                      >
                        <span className="font-medium text-slate-800">
                          {o.code} — {o.title}
                        </span>
                        <span className="text-blue-700">{o.status}</span>
                      </button>
                    ))}
                    {searchResults.products.map((p) => (
                      <button
                        key={`p-${p.id}`}
                        type="button"
                        onClick={() => {
                          onNavigate('inventory');
                          setSearchTerm('');
                          setSearchResults(null);
                        }}
                        className="w-full text-left px-2 py-1.5 rounded hover:bg-slate-50 flex justify-between"
                      >
                        <span className="font-medium text-slate-800">{p.name}</span>
                        <span className="text-slate-400">Stock · {p.sku}</span>
                      </button>
                    ))}
                    {searchResults.services.map((s) => (
                      <button
                        key={`s-${s.id}`}
                        type="button"
                        onClick={() => {
                          onNavigate('sales');
                          setSearchTerm('');
                          setSearchResults(null);
                        }}
                        className="w-full text-left px-2 py-1.5 rounded hover:bg-slate-50 flex justify-between"
                      >
                        <span className="font-medium text-slate-800">{s.name}</span>
                        <span className="text-slate-400">Serviço · {s.code}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {onQuickSale && hasRole(['ADMINISTRADOR', 'GERENTE', 'COMERCIAL']) && (
              <button
                type="button"
                onClick={onQuickSale}
                className="hidden sm:inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                Nova Venda / Orçamento
              </button>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative p-2 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
                aria-label="Notificações"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-blue-700 text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                    {unreadNotifications}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-xl z-50">
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900">Notificações</span>
                    <button
                      type="button"
                      onClick={markAllRead}
                      className="inline-flex items-center gap-1 text-xs text-blue-700 hover:underline cursor-pointer"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      Marcar todas lidas
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <p className="p-4 text-xs text-slate-500 text-center">
                        Sem notificações recentes.
                      </p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            if (!n.isRead) markOneRead(n.id);
                          }}
                          className={`w-full text-left p-3.5 text-xs block ${
                            n.isRead ? 'bg-white' : 'bg-blue-50/50 hover:bg-blue-50 cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">{n.title}</span>
                            <span className="text-[11px] text-slate-400">
                              {formatDateTimePT(n.createdAt)}
                            </span>
                          </div>
                          <p className="text-slate-600 mt-1">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
};
