import React, { useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ToastProvider } from './components/ui/Toast';
import { LoginScreen } from './components/LoginScreen';
import { Layout, NavSection } from './components/Layout';
import { DashboardPage } from './pages/DashboardPage';
import { SalesPage } from './pages/SalesPage';
import { CustomersPage } from './pages/CustomersPage';
import { OrdersPage } from './pages/OrdersPage';
import { ProductionPage } from './pages/ProductionPage';
import { InventoryPage } from './pages/InventoryPage';
import { PurchasesPage } from './pages/PurchasesPage';
import { FinancePage } from './pages/FinancePage';
import { InvoicePaymentPage } from './pages/InvoicePaymentPage';
import { ReportsPage } from './pages/ReportsPage';
import { StaffAndCompanyPage } from './pages/StaffAndCompanyPage';

const AppContent: React.FC = () => {
  const { profile, loading } = useAuth();
  const [section, setSection] = useState<NavSection>('dashboard');
  const [checkoutOrderId, setCheckoutOrderId] = useState<number | null>(null);

  const openCheckout = (orderId?: number | null) => {
    setCheckoutOrderId(orderId ?? null);
    setSection('checkout');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-9 h-9 border-2 border-blue-700 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-medium text-slate-600">
            A carregar NELLP CHUZUAY ERP...
          </p>
        </div>
      </div>
    );
  }

  if (!profile) {
    return <LoginScreen />;
  }

  return (
    <Layout
      active={section}
      onNavigate={(next) => {
        if (next !== 'checkout') setCheckoutOrderId(null);
        setSection(next);
      }}
      onQuickSale={() => setSection('sales')}
    >
      {section === 'dashboard' && <DashboardPage onNavigate={setSection} />}
      {section === 'sales' && <SalesPage onOpenCheckout={openCheckout} />}
      {section === 'customers' && <CustomersPage onOpenCheckout={openCheckout} />}
      {section === 'orders' && <OrdersPage onOpenCheckout={openCheckout} />}
      {section === 'production' && <ProductionPage />}
      {section === 'inventory' && <InventoryPage />}
      {section === 'purchases' && <PurchasesPage />}
      {section === 'finance' && <FinancePage onOpenCheckout={openCheckout} />}
      {section === 'checkout' && (
        <InvoicePaymentPage
          initialOrderId={checkoutOrderId}
          onSelectOrder={setCheckoutOrderId}
          onNavigate={setSection}
        />
      )}
      {section === 'reports' && <ReportsPage />}
      {section === 'staff' && <StaffAndCompanyPage />}
    </Layout>
  );
};

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ToastProvider>
  );
}
