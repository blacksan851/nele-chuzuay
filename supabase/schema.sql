-- ============================================================================
-- NELLP CHUZUAY – GRÁFICA & PUBLICIDADE (ERP)
-- Schema completo PostgreSQL para Supabase (SQL Editor -> New Query -> Run)
-- ============================================================================

-- 1. Configurações da Empresa
CREATE TABLE IF NOT EXISTS public.company_settings (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL DEFAULT 'NELLP CHUZUAY – GRÁFICA & PUBLICIDADE',
  short_name TEXT NOT NULL DEFAULT 'NELLP CHUZUAY',
  nuit TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  whatsapp TEXT DEFAULT '',
  email TEXT DEFAULT '',
  address TEXT DEFAULT 'Maputo, Moçambique',
  city TEXT DEFAULT 'Maputo',
  currency TEXT NOT NULL DEFAULT 'MZN',
  logo_url TEXT DEFAULT '/assets/aistudio/image_6d01074a.png',
  payment_terms_default TEXT DEFAULT '50% na adjudicação, 50% na entrega',
  default_design_fee DOUBLE PRECISION NOT NULL DEFAULT 500,
  updated_at TIMESTAMP DEFAULT NOW()
);

-- 2. Perfis de Funcionários e Permissões
CREATE TABLE IF NOT EXISTS public.profiles (
  id SERIAL PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  password_hash TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'COMERCIAL',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  invited_by TEXT DEFAULT '',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS profiles_email_idx ON public.profiles (email);
CREATE INDEX IF NOT EXISTS profiles_role_idx ON public.profiles (role);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS password_hash TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS public.user_roles (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  assigned_by TEXT DEFAULT '',
  assigned_at TIMESTAMP DEFAULT NOW()
);

-- 3. Clientes
CREATE TABLE IF NOT EXISTS public.customers (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  company TEXT DEFAULT '',
  phone TEXT NOT NULL,
  whatsapp TEXT DEFAULT '',
  email TEXT DEFAULT '',
  address TEXT DEFAULT '',
  nuit TEXT DEFAULT '',
  customer_type TEXT NOT NULL DEFAULT 'CLIENTE_FINAL',
  notes TEXT DEFAULT '',
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS customers_name_idx ON public.customers (name);

-- 4. Fornecedores
CREATE TABLE IF NOT EXISTS public.suppliers (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  contact_name TEXT DEFAULT '',
  phone TEXT NOT NULL,
  whatsapp TEXT DEFAULT '',
  email TEXT DEFAULT '',
  address TEXT DEFAULT '',
  nuit TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- 5. Catálogo de Serviços Gráficos e Publicitários
CREATE TABLE IF NOT EXISTS public.service_categories (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  production_area TEXT NOT NULL,
  description TEXT DEFAULT '',
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.services (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  category_id INTEGER NOT NULL REFERENCES public.service_categories(id),
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  unit TEXT NOT NULL DEFAULT 'Unidade',
  base_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  reseller_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  default_design_fee DOUBLE PRECISION NOT NULL DEFAULT 500,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- 6. Stock e Inventário
CREATE TABLE IF NOT EXISTS public.product_categories (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.stock_locations (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.products (
  id SERIAL PRIMARY KEY,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES public.product_categories(id),
  description TEXT DEFAULT '',
  unit TEXT NOT NULL DEFAULT 'Unidade',
  current_stock DOUBLE PRECISION NOT NULL DEFAULT 0,
  min_stock DOUBLE PRECISION NOT NULL DEFAULT 0,
  reserved_stock DOUBLE PRECISION NOT NULL DEFAULT 0,
  purchase_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  avg_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
  supplier_id INTEGER REFERENCES public.suppliers(id),
  location_id INTEGER REFERENCES public.stock_locations(id),
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS products_sku_idx ON public.products (sku);

CREATE TABLE IF NOT EXISTS public.service_recipes (
  id SERIAL PRIMARY KEY,
  service_id INTEGER NOT NULL REFERENCES public.services(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES public.products(id),
  quantity_per_unit DOUBLE PRECISION NOT NULL DEFAULT 1,
  waste_percent DOUBLE PRECISION NOT NULL DEFAULT 5
);

-- 7. Orçamentos
CREATE TABLE IF NOT EXISTS public.quotations (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL REFERENCES public.customers(id),
  issue_date TEXT NOT NULL,
  valid_until TEXT NOT NULL,
  delivery_deadline TEXT DEFAULT '',
  payment_terms TEXT DEFAULT '50% na adjudicação, 50% na entrega',
  status TEXT NOT NULL DEFAULT 'RASCUNHO',
  pricing_tier TEXT NOT NULL DEFAULT 'CLIENTE_FINAL',
  include_design BOOLEAN NOT NULL DEFAULT FALSE,
  design_fee DOUBLE PRECISION NOT NULL DEFAULT 0,
  subtotal DOUBLE PRECISION NOT NULL DEFAULT 0,
  discount_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  notes TEXT DEFAULT '',
  converted_order_id INTEGER,
  created_by INTEGER REFERENCES public.profiles(id),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS quotations_customer_idx ON public.quotations (customer_id);

CREATE TABLE IF NOT EXISTS public.quotation_items (
  id SERIAL PRIMARY KEY,
  quotation_id INTEGER NOT NULL REFERENCES public.quotations(id) ON DELETE CASCADE,
  service_id INTEGER REFERENCES public.services(id),
  description TEXT NOT NULL,
  dimensions TEXT DEFAULT '',
  quantity DOUBLE PRECISION NOT NULL DEFAULT 1,
  unit_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  discount DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_price DOUBLE PRECISION NOT NULL DEFAULT 0
);

-- 8. Encomendas e Vendas Directas
CREATE TABLE IF NOT EXISTS public.orders (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL REFERENCES public.customers(id),
  quotation_id INTEGER REFERENCES public.quotations(id),
  is_direct_sale BOOLEAN NOT NULL DEFAULT FALSE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  entry_date TEXT NOT NULL,
  delivery_deadline TEXT DEFAULT '',
  responsible_id INTEGER REFERENCES public.profiles(id),
  status TEXT NOT NULL DEFAULT 'Pedido recebido',
  pricing_tier TEXT NOT NULL DEFAULT 'CLIENTE_FINAL',
  include_design BOOLEAN NOT NULL DEFAULT FALSE,
  design_fee DOUBLE PRECISION NOT NULL DEFAULT 0,
  subtotal DOUBLE PRECISION NOT NULL DEFAULT 0,
  discount_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  paid_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  production_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
  payment_terms TEXT DEFAULT '',
  cancel_reason TEXT DEFAULT '',
  cancelled_by INTEGER REFERENCES public.profiles(id),
  created_by INTEGER REFERENCES public.profiles(id),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS orders_status_idx ON public.orders (status);
CREATE INDEX IF NOT EXISTS orders_customer_idx ON public.orders (customer_id);

CREATE TABLE IF NOT EXISTS public.order_items (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  service_id INTEGER REFERENCES public.services(id),
  description TEXT NOT NULL,
  dimensions TEXT DEFAULT '',
  quantity DOUBLE PRECISION NOT NULL DEFAULT 1,
  unit_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  discount DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_price DOUBLE PRECISION NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.order_status_history (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  notes TEXT DEFAULT '',
  changed_by INTEGER REFERENCES public.profiles(id),
  created_at TIMESTAMP DEFAULT NOW()
);

-- 9. Produção Gráfica
CREATE TABLE IF NOT EXISTS public.production_orders (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  order_id INTEGER NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  area TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDENTE',
  assigned_to INTEGER REFERENCES public.profiles(id),
  planned_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
  actual_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
  notes TEXT DEFAULT '',
  started_at TIMESTAMP,
  completed_at TIMESTAMP,
  created_by INTEGER REFERENCES public.profiles(id),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.production_materials (
  id SERIAL PRIMARY KEY,
  production_order_id INTEGER NOT NULL REFERENCES public.production_orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES public.products(id),
  planned_qty DOUBLE PRECISION NOT NULL,
  reserved_qty DOUBLE PRECISION NOT NULL DEFAULT 0,
  consumed_qty DOUBLE PRECISION NOT NULL DEFAULT 0,
  unit_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PREVISTO'
);

CREATE TABLE IF NOT EXISTS public.production_tasks (
  id SERIAL PRIMARY KEY,
  production_order_id INTEGER NOT NULL REFERENCES public.production_orders(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  area TEXT NOT NULL,
  assigned_to INTEGER REFERENCES public.profiles(id),
  status TEXT NOT NULL DEFAULT 'PENDENTE',
  completed_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW()
);

-- 10. Movimentos, Reservas e Ajustes de Stock
CREATE TABLE IF NOT EXISTS public.stock_reservations (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  production_order_id INTEGER REFERENCES public.production_orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES public.products(id),
  reserved_qty DOUBLE PRECISION NOT NULL,
  consumed_qty DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ATIVA',
  created_by INTEGER REFERENCES public.profiles(id),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.stock_movements (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES public.products(id),
  type TEXT NOT NULL,
  quantity DOUBLE PRECISION NOT NULL,
  unit_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
  previous_stock DOUBLE PRECISION NOT NULL,
  new_stock DOUBLE PRECISION NOT NULL,
  reference_type TEXT DEFAULT 'MANUAL',
  reference_id INTEGER,
  location_from_id INTEGER,
  location_to_id INTEGER,
  reason TEXT DEFAULT '',
  created_by INTEGER REFERENCES public.profiles(id),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS stock_movements_product_idx ON public.stock_movements (product_id);

CREATE TABLE IF NOT EXISTS public.stock_adjustments (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES public.products(id),
  previous_qty DOUBLE PRECISION NOT NULL,
  adjusted_qty DOUBLE PRECISION NOT NULL,
  difference DOUBLE PRECISION NOT NULL,
  reason TEXT NOT NULL,
  created_by INTEGER REFERENCES public.profiles(id),
  created_at TIMESTAMP DEFAULT NOW()
);

-- 11. Compras
CREATE TABLE IF NOT EXISTS public.purchases (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  supplier_id INTEGER NOT NULL REFERENCES public.suppliers(id),
  invoice_number TEXT DEFAULT '',
  purchase_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDENTE',
  total_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  paid_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  notes TEXT DEFAULT '',
  received_at TIMESTAMP,
  received_by INTEGER REFERENCES public.profiles(id),
  created_by INTEGER REFERENCES public.profiles(id),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.purchase_items (
  id SERIAL PRIMARY KEY,
  purchase_id INTEGER NOT NULL REFERENCES public.purchases(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES public.products(id),
  quantity DOUBLE PRECISION NOT NULL,
  unit_cost DOUBLE PRECISION NOT NULL,
  total_cost DOUBLE PRECISION NOT NULL
);

-- 12. Financeiro, Caixa, Pagamentos e Despesas
CREATE TABLE IF NOT EXISTS public.cash_registers (
  id SERIAL PRIMARY KEY,
  open_date TEXT NOT NULL,
  opened_at TIMESTAMP DEFAULT NOW(),
  closed_at TIMESTAMP,
  opened_by INTEGER NOT NULL REFERENCES public.profiles(id),
  closed_by INTEGER REFERENCES public.profiles(id),
  opening_balance DOUBLE PRECISION NOT NULL DEFAULT 0,
  closing_balance DOUBLE PRECISION,
  expected_balance DOUBLE PRECISION,
  status TEXT NOT NULL DEFAULT 'ABERTO',
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.payments (
  id SERIAL PRIMARY KEY,
  receipt_number TEXT NOT NULL UNIQUE,
  order_id INTEGER REFERENCES public.orders(id),
  customer_id INTEGER REFERENCES public.customers(id),
  purchase_id INTEGER REFERENCES public.purchases(id),
  supplier_id INTEGER REFERENCES public.suppliers(id),
  direction TEXT NOT NULL DEFAULT 'RECEITA',
  payment_type TEXT NOT NULL DEFAULT 'PARCIAL',
  method TEXT NOT NULL DEFAULT 'Numerário',
  amount DOUBLE PRECISION NOT NULL,
  payment_date TEXT NOT NULL,
  reference TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  cash_register_id INTEGER REFERENCES public.cash_registers(id),
  created_by INTEGER REFERENCES public.profiles(id),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS payments_date_idx ON public.payments (payment_date);

CREATE TABLE IF NOT EXISTS public.cash_movements (
  id SERIAL PRIMARY KEY,
  cash_register_id INTEGER NOT NULL REFERENCES public.cash_registers(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  method TEXT NOT NULL DEFAULT 'Numerário',
  reference_type TEXT DEFAULT '',
  reference_id INTEGER,
  created_by INTEGER REFERENCES public.profiles(id),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.expense_categories (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.expenses (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  category_id INTEGER NOT NULL REFERENCES public.expense_categories(id),
  supplier_id INTEGER REFERENCES public.suppliers(id),
  description TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  paid_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  expense_date TEXT NOT NULL,
  due_date TEXT DEFAULT '',
  payment_method TEXT DEFAULT 'Numerário',
  status TEXT NOT NULL DEFAULT 'PAGA',
  notes TEXT DEFAULT '',
  cash_register_id INTEGER REFERENCES public.cash_registers(id),
  created_by INTEGER REFERENCES public.profiles(id),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS expenses_date_idx ON public.expenses (expense_date);

-- 13. Ficheiros, Notificações e Auditoria
CREATE TABLE IF NOT EXISTS public.files (
  id SERIAL PRIMARY KEY,
  bucket TEXT NOT NULL,
  file_name TEXT NOT NULL,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  storage_path TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  uploaded_by INTEGER REFERENCES public.profiles(id),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES public.profiles(id),
  target_role TEXT DEFAULT '',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'INFO',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  entity_type TEXT DEFAULT '',
  entity_id INTEGER,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES public.profiles(id),
  user_email TEXT DEFAULT '',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT DEFAULT '',
  details TEXT DEFAULT '',
  created_at TIMESTAMP DEFAULT NOW()
);

-- ============================================================================
-- Segurança Supabase (RLS activa sem acesso público via chave anon)
-- A ligação do servidor via DATABASE_URL (role postgres) mantém acesso total.
-- ============================================================================
ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quotation_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_registers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- Dados de Referência Iniciais (Empresa + Categorias de Operação)
-- ============================================================================
INSERT INTO public.company_settings (
  name, short_name, address, city, currency, logo_url, payment_terms_default, default_design_fee
)
SELECT
  'NELLP CHUZUAY – GRÁFICA & PUBLICIDADE',
  'NELLP CHUZUAY',
  'Maputo, Moçambique',
  'Maputo',
  'MZN',
  '/assets/aistudio/image_6d01074a.png',
  '50% na adjudicação, 50% na entrega',
  500
WHERE NOT EXISTS (SELECT 1 FROM public.company_settings);

INSERT INTO public.service_categories (name, production_area, description) VALUES
  ('Design gráfico', 'Design gráfico', 'Criação de identidade visual, paginação e arte final'),
  ('Impressão digital', 'Impressão digital', 'Lonas, vinis, autocolantes e papel grande formato'),
  ('Recorte de vinil', 'Recorte de vinil', 'Plotter de recorte para viaturas, montras e sinalética'),
  ('Personalização de camisetas', 'Personalização de camisetas', 'Estampagem DTF, vinil têxtil e serigrafia'),
  ('Personalização de canecas', 'Personalização de canecas', 'Sublimação e gravação em canecas'),
  ('Produção de brindes', 'Produção de brindes', 'Esferográficas, chaveiros, agendas e bonés'),
  ('Letras 2D e 3D', 'Letras 2D e 3D', 'Letras em relevo PVC, acrílico e aço'),
  ('PVC', 'PVC', 'Placas informativas e estruturas em PVC'),
  ('Acrílico', 'Acrílico', 'Troféus, expositores e placas em acrílico'),
  ('Backlight', 'Backlight', 'Caixas de luz e painéis retroiluminados'),
  ('Iluminação LED', 'Iluminação LED', 'Instalação e módulos LED para letreiros'),
  ('Montagem', 'Montagem', 'Aplicação e instalação no local do cliente'),
  ('Acabamento', 'Acabamento', 'Laminação, ilhós, corte, dobra e encadernação')
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.product_categories (name, description) VALUES
  ('Vinil', 'Vinil adesivo de recorte, impressão e vidro jateado'),
  ('Lona', 'Lona frontlit, backlit e mesh para grande formato'),
  ('PVC', 'Chapas de PVC expandido e rígido'),
  ('Acrílico', 'Chapas de acrílico cristal e colorido'),
  ('MDF', 'Chapas de MDF para corte e gravação'),
  ('Papel', 'Papel couché, cartolina, fotográfico e papel de sublimação'),
  ('Tintas', 'Tintas ecosolvente, UV, DTF e sublimação'),
  ('LED', 'Módulos LED, fitas LED e néon flex'),
  ('Fontes de alimentação', 'Fontes 12V e 24V para reclamos luminosos'),
  ('Materiais eléctricos', 'Cabos, conectores, interruptores e temporizadores'),
  ('Tecidos', 'Tecidos para bandeiras, backdrops e têxteis'),
  ('Camisetas', 'Camisetas lisas em algodão e poliéster para personalização'),
  ('Canecas', 'Canecas brancas, mágicas e térmicas para sublimação'),
  ('Bonés', 'Bonés para bordado, DTF e transfer'),
  ('Embalagens', 'Caixas, sacos personalizados e fitas de embalagem'),
  ('Outros materiais', 'Acessórios, colas, parafusos, ilhós e consumíveis diversos')
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.stock_locations (name, description) VALUES
  ('Armazém Principal', 'Stock geral de rolos, chapas e consumíveis'),
  ('Sala de Impressão', 'Tintas, papéis e bobines em uso'),
  ('Oficina Acrílico & LED', 'Chapas de PVC, acrílico, LEDs e fontes'),
  ('Balcão Comercial', 'Brindes, camisetas, canecas e entregas')
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.expense_categories (name, description) VALUES
  ('Compra de materiais', 'Aquisição de matérias-primas e consumíveis'),
  ('Energia', 'Factura de electricidade EDM'),
  ('Internet', 'Serviços de internet e comunicações'),
  ('Transporte', 'Combustível, entregas e deslocações de montagem'),
  ('Salários', 'Remunerações e subsídios dos colaboradores'),
  ('Manutenção', 'Manutenção de impressoras, plotters e equipamentos'),
  ('Renda', 'Arrendamento das instalações da gráfica'),
  ('Outros custos', 'Despesas operacionais e administrativas diversas')
ON CONFLICT (name) DO NOTHING;
