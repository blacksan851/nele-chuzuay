import {
  pgTable,
  serial,
  text,
  integer,
  doublePrecision,
  boolean,
  timestamp,
  index,
} from 'drizzle-orm/pg-core';

// 1. Configurações da Empresa (Propriedade exclusiva Nellp Chuzuay)
export const companySettings = pgTable('company_settings', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().default('NELLP CHUZUAY – GRÁFICA & PUBLICIDADE'),
  shortName: text('short_name').notNull().default('NELLP CHUZUAY'),
  nuit: text('nuit').default(''),
  phone: text('phone').default(''),
  whatsapp: text('whatsapp').default(''),
  email: text('email').default(''),
  address: text('address').default('Maputo, Moçambique'),
  city: text('city').default('Maputo'),
  currency: text('currency').notNull().default('MZN'),
  logoUrl: text('logo_url').default('/assets/aistudio/image_6d01074a.png'),
  paymentTermsDefault: text('payment_terms_default').default('50% na adjudicação, 50% na entrega'),
  defaultDesignFee: doublePrecision('default_design_fee').notNull().default(500),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// 2. Perfis de Funcionários e Permissões
export const profiles = pgTable(
  'profiles',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    phone: text('phone').default(''),
    passwordHash: text('password_hash').notNull().default(''),
    role: text('role').notNull().default('COMERCIAL'),
    isActive: boolean('is_active').notNull().default(true),
    invitedBy: text('invited_by').default(''),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [index('profiles_email_idx').on(table.email), index('profiles_role_idx').on(table.role)]
);

export const userRoles = pgTable('user_roles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull(),
  role: text('role').notNull(),
  assignedBy: text('assigned_by').default(''),
  assignedAt: timestamp('assigned_at').defaultNow(),
});

// 3. Clientes
export const customers = pgTable(
  'customers',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    company: text('company').default(''),
    phone: text('phone').notNull(),
    whatsapp: text('whatsapp').default(''),
    email: text('email').default(''),
    address: text('address').default(''),
    nuit: text('nuit').default(''),
    customerType: text('customer_type').notNull().default('CLIENTE_FINAL'),
    notes: text('notes').default(''),
    archived: boolean('archived').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [index('customers_name_idx').on(table.name)]
);

// 4. Fornecedores
export const suppliers = pgTable('suppliers', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  contactName: text('contact_name').default(''),
  phone: text('phone').notNull(),
  whatsapp: text('whatsapp').default(''),
  email: text('email').default(''),
  address: text('address').default(''),
  nuit: text('nuit').default(''),
  notes: text('notes').default(''),
  archived: boolean('archived').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// 5. Serviços Gráficos e Publicitários + Ficha Técnica
export const serviceCategories = pgTable('service_categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  productionArea: text('production_area').notNull(),
  description: text('description').default(''),
  createdAt: timestamp('created_at').defaultNow(),
});

export const services = pgTable('services', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  categoryId: integer('category_id')
    .references(() => serviceCategories.id)
    .notNull(),
  name: text('name').notNull(),
  description: text('description').default(''),
  unit: text('unit').notNull().default('Unidade'),
  basePrice: doublePrecision('base_price').notNull().default(0),
  resellerPrice: doublePrecision('reseller_price').notNull().default(0),
  defaultDesignFee: doublePrecision('default_design_fee').notNull().default(500),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// 6. Stock e Inventário
export const productCategories = pgTable('product_categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description').default(''),
});

export const stockLocations = pgTable('stock_locations', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description').default(''),
});

export const products = pgTable(
  'products',
  {
    id: serial('id').primaryKey(),
    sku: text('sku').notNull().unique(),
    name: text('name').notNull(),
    categoryId: integer('category_id')
      .references(() => productCategories.id)
      .notNull(),
    description: text('description').default(''),
    unit: text('unit').notNull().default('Unidade'),
    currentStock: doublePrecision('current_stock').notNull().default(0),
    minStock: doublePrecision('min_stock').notNull().default(0),
    reservedStock: doublePrecision('reserved_stock').notNull().default(0),
    purchasePrice: doublePrecision('purchase_price').notNull().default(0),
    avgCost: doublePrecision('avg_cost').notNull().default(0),
    supplierId: integer('supplier_id').references(() => suppliers.id),
    locationId: integer('location_id').references(() => stockLocations.id),
    archived: boolean('archived').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [index('products_sku_idx').on(table.sku)]
);

// Ficha técnica padrão de materiais por serviço
export const serviceRecipes = pgTable('service_recipes', {
  id: serial('id').primaryKey(),
  serviceId: integer('service_id')
    .references(() => services.id, { onDelete: 'cascade' })
    .notNull(),
  productId: integer('product_id')
    .references(() => products.id)
    .notNull(),
  quantityPerUnit: doublePrecision('quantity_per_unit').notNull().default(1),
  wastePercent: doublePrecision('waste_percent').notNull().default(5),
});

// 7. Orçamentos
export const quotations = pgTable(
  'quotations',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    customerId: integer('customer_id')
      .references(() => customers.id)
      .notNull(),
    issueDate: text('issue_date').notNull(),
    validUntil: text('valid_until').notNull(),
    deliveryDeadline: text('delivery_deadline').default(''),
    paymentTerms: text('payment_terms').default('50% na adjudicação, 50% na entrega'),
    status: text('status').notNull().default('RASCUNHO'),
    pricingTier: text('pricing_tier').notNull().default('CLIENTE_FINAL'),
    includeDesign: boolean('include_design').notNull().default(false),
    designFee: doublePrecision('design_fee').notNull().default(0),
    subtotal: doublePrecision('subtotal').notNull().default(0),
    discountAmount: doublePrecision('discount_amount').notNull().default(0),
    totalAmount: doublePrecision('total_amount').notNull().default(0),
    notes: text('notes').default(''),
    convertedOrderId: integer('converted_order_id'),
    createdBy: integer('created_by').references(() => profiles.id),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [index('quotations_customer_idx').on(table.customerId)]
);

export const quotationItems = pgTable('quotation_items', {
  id: serial('id').primaryKey(),
  quotationId: integer('quotation_id')
    .references(() => quotations.id, { onDelete: 'cascade' })
    .notNull(),
  serviceId: integer('service_id').references(() => services.id),
  description: text('description').notNull(),
  dimensions: text('dimensions').default(''),
  quantity: doublePrecision('quantity').notNull().default(1),
  unitPrice: doublePrecision('unit_price').notNull().default(0),
  discount: doublePrecision('discount').notNull().default(0),
  totalPrice: doublePrecision('total_price').notNull().default(0),
});

// 8. Encomendas e Vendas Directas
export const orders = pgTable(
  'orders',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    customerId: integer('customer_id')
      .references(() => customers.id)
      .notNull(),
    quotationId: integer('quotation_id').references(() => quotations.id),
    isDirectSale: boolean('is_direct_sale').notNull().default(false),
    title: text('title').notNull(),
    description: text('description').default(''),
    entryDate: text('entry_date').notNull(),
    deliveryDeadline: text('delivery_deadline').default(''),
    responsibleId: integer('responsible_id').references(() => profiles.id),
    status: text('status').notNull().default('Pedido recebido'),
    pricingTier: text('pricing_tier').notNull().default('CLIENTE_FINAL'),
    includeDesign: boolean('include_design').notNull().default(false),
    designFee: doublePrecision('design_fee').notNull().default(0),
    subtotal: doublePrecision('subtotal').notNull().default(0),
    discountAmount: doublePrecision('discount_amount').notNull().default(0),
    totalAmount: doublePrecision('total_amount').notNull().default(0),
    paidAmount: doublePrecision('paid_amount').notNull().default(0),
    productionCost: doublePrecision('production_cost').notNull().default(0),
    paymentTerms: text('payment_terms').default(''),
    cancelReason: text('cancel_reason').default(''),
    cancelledBy: integer('cancelled_by').references(() => profiles.id),
    createdBy: integer('created_by').references(() => profiles.id),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [index('orders_status_idx').on(table.status), index('orders_customer_idx').on(table.customerId)]
);

export const orderItems = pgTable('order_items', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  serviceId: integer('service_id').references(() => services.id),
  description: text('description').notNull(),
  dimensions: text('dimensions').default(''),
  quantity: doublePrecision('quantity').notNull().default(1),
  unitPrice: doublePrecision('unit_price').notNull().default(0),
  discount: doublePrecision('discount').notNull().default(0),
  totalPrice: doublePrecision('total_price').notNull().default(0),
});

export const orderStatusHistory = pgTable('order_status_history', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  previousStatus: text('previous_status'),
  newStatus: text('new_status').notNull(),
  notes: text('notes').default(''),
  changedBy: integer('changed_by').references(() => profiles.id),
  createdAt: timestamp('created_at').defaultNow(),
});

// 9. Produção Gráfica
export const productionOrders = pgTable('production_orders', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  area: text('area').notNull(),
  status: text('status').notNull().default('PENDENTE'),
  assignedTo: integer('assigned_to').references(() => profiles.id),
  plannedCost: doublePrecision('planned_cost').notNull().default(0),
  actualCost: doublePrecision('actual_cost').notNull().default(0),
  notes: text('notes').default(''),
  startedAt: timestamp('started_at'),
  completedAt: timestamp('completed_at'),
  createdBy: integer('created_by').references(() => profiles.id),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const productionMaterials = pgTable('production_materials', {
  id: serial('id').primaryKey(),
  productionOrderId: integer('production_order_id')
    .references(() => productionOrders.id, { onDelete: 'cascade' })
    .notNull(),
  productId: integer('product_id')
    .references(() => products.id)
    .notNull(),
  plannedQty: doublePrecision('planned_qty').notNull(),
  reservedQty: doublePrecision('reserved_qty').notNull().default(0),
  consumedQty: doublePrecision('consumed_qty').notNull().default(0),
  unitCost: doublePrecision('unit_cost').notNull().default(0),
  status: text('status').notNull().default('PREVISTO'),
});

export const productionTasks = pgTable('production_tasks', {
  id: serial('id').primaryKey(),
  productionOrderId: integer('production_order_id')
    .references(() => productionOrders.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  area: text('area').notNull(),
  assignedTo: integer('assigned_to').references(() => profiles.id),
  status: text('status').notNull().default('PENDENTE'),
  completedAt: timestamp('completed_at'),
  createdAt: timestamp('created_at').defaultNow(),
});

// 10. Movimentos, Reservas e Ajustes de Stock
export const stockReservations = pgTable('stock_reservations', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  productionOrderId: integer('production_order_id').references(() => productionOrders.id, {
    onDelete: 'cascade',
  }),
  productId: integer('product_id')
    .references(() => products.id)
    .notNull(),
  reservedQty: doublePrecision('reserved_qty').notNull(),
  consumedQty: doublePrecision('consumed_qty').notNull().default(0),
  status: text('status').notNull().default('ATIVA'),
  createdBy: integer('created_by').references(() => profiles.id),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const stockMovements = pgTable(
  'stock_movements',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .references(() => products.id)
      .notNull(),
    type: text('type').notNull(),
    quantity: doublePrecision('quantity').notNull(),
    unitCost: doublePrecision('unit_cost').notNull().default(0),
    previousStock: doublePrecision('previous_stock').notNull(),
    newStock: doublePrecision('new_stock').notNull(),
    referenceType: text('reference_type').default('MANUAL'),
    referenceId: integer('reference_id'),
    locationFromId: integer('location_from_id'),
    locationToId: integer('location_to_id'),
    reason: text('reason').default(''),
    createdBy: integer('created_by').references(() => profiles.id),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [index('stock_movements_product_idx').on(table.productId)]
);

export const stockAdjustments = pgTable('stock_adjustments', {
  id: serial('id').primaryKey(),
  productId: integer('product_id')
    .references(() => products.id)
    .notNull(),
  previousQty: doublePrecision('previous_qty').notNull(),
  adjustedQty: doublePrecision('adjusted_qty').notNull(),
  difference: doublePrecision('difference').notNull(),
  reason: text('reason').notNull(),
  createdBy: integer('created_by').references(() => profiles.id),
  createdAt: timestamp('created_at').defaultNow(),
});

// 11. Compras
export const purchases = pgTable('purchases', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  supplierId: integer('supplier_id')
    .references(() => suppliers.id)
    .notNull(),
  invoiceNumber: text('invoice_number').default(''),
  purchaseDate: text('purchase_date').notNull(),
  status: text('status').notNull().default('PENDENTE'),
  totalAmount: doublePrecision('total_amount').notNull().default(0),
  paidAmount: doublePrecision('paid_amount').notNull().default(0),
  notes: text('notes').default(''),
  receivedAt: timestamp('received_at'),
  receivedBy: integer('received_by').references(() => profiles.id),
  createdBy: integer('created_by').references(() => profiles.id),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const purchaseItems = pgTable('purchase_items', {
  id: serial('id').primaryKey(),
  purchaseId: integer('purchase_id')
    .references(() => purchases.id, { onDelete: 'cascade' })
    .notNull(),
  productId: integer('product_id')
    .references(() => products.id)
    .notNull(),
  quantity: doublePrecision('quantity').notNull(),
  unitCost: doublePrecision('unit_cost').notNull(),
  totalCost: doublePrecision('total_cost').notNull(),
});

// 12. Financeiro, Caixa, Pagamentos e Despesas
export const cashRegisters = pgTable('cash_registers', {
  id: serial('id').primaryKey(),
  openDate: text('open_date').notNull(),
  openedAt: timestamp('opened_at').defaultNow(),
  closedAt: timestamp('closed_at'),
  openedBy: integer('opened_by')
    .references(() => profiles.id)
    .notNull(),
  closedBy: integer('closed_by').references(() => profiles.id),
  openingBalance: doublePrecision('opening_balance').notNull().default(0),
  closingBalance: doublePrecision('closing_balance'),
  expectedBalance: doublePrecision('expected_balance'),
  status: text('status').notNull().default('ABERTO'),
  notes: text('notes').default(''),
});

export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    receiptNumber: text('receipt_number').notNull().unique(),
    orderId: integer('order_id').references(() => orders.id),
    customerId: integer('customer_id').references(() => customers.id),
    purchaseId: integer('purchase_id').references(() => purchases.id),
    supplierId: integer('supplier_id').references(() => suppliers.id),
    direction: text('direction').notNull().default('RECEITA'),
    paymentType: text('payment_type').notNull().default('PARCIAL'),
    method: text('method').notNull().default('Numerário'),
    amount: doublePrecision('amount').notNull(),
    paymentDate: text('payment_date').notNull(),
    reference: text('reference').default(''),
    notes: text('notes').default(''),
    cashRegisterId: integer('cash_register_id').references(() => cashRegisters.id),
    createdBy: integer('created_by').references(() => profiles.id),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [index('payments_date_idx').on(table.paymentDate)]
);

export const cashMovements = pgTable('cash_movements', {
  id: serial('id').primaryKey(),
  cashRegisterId: integer('cash_register_id')
    .references(() => cashRegisters.id, { onDelete: 'cascade' })
    .notNull(),
  type: text('type').notNull(),
  category: text('category').notNull(),
  description: text('description').notNull(),
  amount: doublePrecision('amount').notNull(),
  method: text('method').notNull().default('Numerário'),
  referenceType: text('reference_type').default(''),
  referenceId: integer('reference_id'),
  createdBy: integer('created_by').references(() => profiles.id),
  createdAt: timestamp('created_at').defaultNow(),
});

export const expenseCategories = pgTable('expense_categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description').default(''),
});

export const expenses = pgTable(
  'expenses',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    categoryId: integer('category_id')
      .references(() => expenseCategories.id)
      .notNull(),
    supplierId: integer('supplier_id').references(() => suppliers.id),
    description: text('description').notNull(),
    amount: doublePrecision('amount').notNull(),
    paidAmount: doublePrecision('paid_amount').notNull().default(0),
    expenseDate: text('expense_date').notNull(),
    dueDate: text('due_date').default(''),
    paymentMethod: text('payment_method').default('Numerário'),
    status: text('status').notNull().default('PAGA'),
    notes: text('notes').default(''),
    cashRegisterId: integer('cash_register_id').references(() => cashRegisters.id),
    createdBy: integer('created_by').references(() => profiles.id),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [index('expenses_date_idx').on(table.expenseDate)]
);

// 13. Ficheiros, Notificações e Auditoria
export const files = pgTable('files', {
  id: serial('id').primaryKey(),
  bucket: text('bucket').notNull(),
  fileName: text('file_name').notNull(),
  originalName: text('original_name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  storagePath: text('storage_path').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: integer('entity_id').notNull(),
  uploadedBy: integer('uploaded_by').references(() => profiles.id),
  createdAt: timestamp('created_at').defaultNow(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => profiles.id),
  targetRole: text('target_role').default(''),
  title: text('title').notNull(),
  message: text('message').notNull(),
  type: text('type').notNull().default('INFO'),
  isRead: boolean('is_read').notNull().default(false),
  entityType: text('entity_type').default(''),
  entityId: integer('entity_id'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => profiles.id),
  userEmail: text('user_email').default(''),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').default(''),
  details: text('details').default(''),
  createdAt: timestamp('created_at').defaultNow(),
});
