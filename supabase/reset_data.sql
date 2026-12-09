-- ============================================================================
-- NELLP CHUZUAY – LIMPEZA TOTAL DE DADOS ANTIGOS (SUPABASE SQL EDITOR)
-- Remove todos os utilizadores, vendas, encomendas, clientes, stock e caixa,
-- mantendo intactas as tabelas, categorias base e identidade da empresa.
-- Após executar, o sistema volta ao ecrã de Registo do Administrador Único.
-- ============================================================================

TRUNCATE TABLE
  public.audit_logs,
  public.notifications,
  public.files,
  public.cash_movements,
  public.payments,
  public.expenses,
  public.cash_registers,
  public.purchase_items,
  public.purchases,
  public.stock_adjustments,
  public.stock_movements,
  public.stock_reservations,
  public.production_tasks,
  public.production_materials,
  public.production_orders,
  public.order_status_history,
  public.order_items,
  public.orders,
  public.quotation_items,
  public.quotations,
  public.service_recipes,
  public.products,
  public.services,
  public.suppliers,
  public.customers,
  public.user_roles,
  public.profiles
RESTART IDENTITY CASCADE;
