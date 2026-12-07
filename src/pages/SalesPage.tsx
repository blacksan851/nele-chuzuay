import React, { useEffect, useState, useCallback } from 'react';
import {
  Plus,
  Trash2,
  FileDown,
  MessageCircle,
  ArrowRightLeft,
  Wrench,
  ShoppingBag,
  Pencil,
  Calculator,
  CreditCard,
  SlidersHorizontal,
  FolderPlus,
  Power,
  Search,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  addDaysISO,
  buildWhatsAppLink,
  formatDatePT,
  formatMZN,
  formatNumber,
  todayISO,
} from '../lib/format';
import { generateQuotationPDF } from '../lib/documents';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../components/ui/Toast';
import { Modal } from '../components/ui/Modal';
import {
  QuotationCalculator,
  type CalculatorTransferPayload,
} from '../components/QuotationCalculator';

type PricingTier = 'CLIENTE_FINAL' | 'REVENDEDOR';

interface CustomerOption {
  id: number;
  code: string;
  name: string;
  company: string;
  phone: string;
  whatsapp: string;
  nuit: string;
  customer_type?: PricingTier;
  customerType?: PricingTier;
}

interface ServiceCategory {
  id: number;
  name: string;
  productionArea: string;
  description?: string;
}

interface ServiceRecipe {
  id: number;
  productId: number;
  productName: string;
  productUnit: string;
  quantityPerUnit: number;
  wastePercent: number;
}

interface ServiceItem {
  id: number;
  code: string;
  categoryId: number;
  categoryName: string;
  productionArea?: string;
  name: string;
  description: string;
  unit: string;
  basePrice: number;
  resellerPrice: number;
  defaultDesignFee: number;
  active?: boolean;
  recipes: ServiceRecipe[];
}

const PRODUCTION_AREA_OPTIONS = [
  'Impressão digital',
  'Design gráfico',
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

const SERVICE_UNIT_OPTIONS = [
  'm²',
  'Metro',
  'Metro quadrado',
  'Unidade',
  'Peça',
  'Conjunto',
  'Folha',
  'Resma',
  'Hora',
];

interface QuotationRow {
  id: number;
  code: string;
  customerId: number;
  issueDate: string;
  validUntil: string;
  deliveryDeadline: string;
  paymentTerms: string;
  status: string;
  pricingTier?: PricingTier;
  includeDesign?: boolean;
  designFee?: number;
  subtotal: number;
  discountAmount: number;
  totalAmount: number;
  notes: string;
  convertedOrderId: number | null;
  customer: CustomerOption | null;
  items: Array<{
    id: number;
    serviceId: number | null;
    description: string;
    dimensions: string;
    quantity: number;
    unitPrice: number;
    discount: number;
    totalPrice: number;
  }>;
}

interface ProductOption {
  id: number;
  sku: string;
  name: string;
  unit: string;
}

interface LineDraft {
  serviceId: number | null;
  description: string;
  dimensions: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  meterCalcOpen?: boolean;
  widthInput?: string;
  heightInput?: string;
  measureUnit?: 'm' | 'cm';
  pieces?: number;
}

function usesMeters(unit?: string | null): boolean {
  if (!unit) return false;
  return /(m²|m2|metro)/i.test(unit);
}

function parseAreaM2(dimensions: string): number | null {
  const match = dimensions
    .trim()
    .match(
      /^(\d+(?:[.,]\d+)?)\s*(cm|m)?\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(cm|m)?(?:\s*\((\d+)\s*(?:un|peças?|x)?\))?$/i
    );
  if (!match) return null;
  const w = parseFloat(match[1].replace(',', '.'));
  const h = parseFloat(match[3].replace(',', '.'));
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;

  const unitW = match[2]?.toLowerCase();
  const unitH = match[4]?.toLowerCase();
  const effectiveUnitW = unitW || unitH || 'm';
  const effectiveUnitH = unitH || unitW || 'm';

  const wM = effectiveUnitW === 'cm' ? w / 100 : w;
  const hM = effectiveUnitH === 'cm' ? h / 100 : h;
  const copies = match[5] ? Math.max(1, parseInt(match[5], 10)) : 1;

  return Math.round(wM * hM * copies * 100) / 100;
}

interface SalesPageProps {
  onOpenCheckout?: (orderId?: number | null) => void;
}

export const SalesPage: React.FC<SalesPageProps> = ({ onOpenCheckout }) => {
  const { company, hasRole } = useAuth();
  const { notifySuccess, notifyError } = useToast();

  const [tab, setTab] = useState<'quotations' | 'services'>('quotations');
  const [quotations, setQuotations] = useState<QuotationRow[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal: Novo Orçamento ou Venda Directa
  const [docModalMode, setDocModalMode] = useState<'QUOTATION' | 'DIRECT_SALE' | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<number>(0);
  const [pricingTier, setPricingTier] = useState<PricingTier>('CLIENTE_FINAL');
  const [includeDesign, setIncludeDesign] = useState(false);
  const [designFee, setDesignFee] = useState(500);
  const [validUntil, setValidUntil] = useState(addDaysISO(15));
  const [deliveryDeadline, setDeliveryDeadline] = useState(addDaysISO(5));
  const [paymentTerms, setPaymentTerms] = useState('50% na adjudicação, 50% na entrega');
  const [discountAmount, setDiscountAmount] = useState(0);
  const [notes, setNotes] = useState('');
  const [payNowAmount, setPayNowAmount] = useState(0);
  const [payMethod, setPayMethod] = useState('Numerário');
  const [payRef, setPayRef] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([
    { serviceId: null, description: '', dimensions: '', quantity: 1, unitPrice: 0, discount: 0 },
  ]);
  const [submitting, setSubmitting] = useState(false);

  // Modal: Novo / Editar Serviço
  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<ServiceItem | null>(null);
  const [srvForm, setSrvForm] = useState({
    categoryId: 0,
    name: '',
    description: '',
    unit: 'm²',
    basePrice: 0,
    resellerPrice: 0,
    defaultDesignFee: 500,
    active: true,
  });
  const [srvModalNewCatOpen, setSrvModalNewCatOpen] = useState(false);
  const [srvModalNewCatName, setSrvModalNewCatName] = useState('');
  const [srvModalNewCatArea, setSrvModalNewCatArea] = useState('Impressão digital');

  // Modal: Novo / Editar Tipo de Catálogo (Categoria de Serviço)
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<ServiceCategory | null>(null);
  const [catForm, setCatForm] = useState({
    name: '',
    productionArea: 'Impressão digital',
    description: '',
  });

  // Filtros do Catálogo de Serviços
  const [selectedCatalogCategoryId, setSelectedCatalogCategoryId] = useState<number>(0);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [showInactiveServices, setShowInactiveServices] = useState(false);

  // Painel Inline de Personalização/Cadastro de Catálogo dentro da Nova Venda Directa / Novo Orçamento
  const [inlineCatalogOpen, setInlineCatalogOpen] = useState(false);
  const [inlineCatalogMode, setInlineCatalogMode] = useState<'CREATE' | 'EDIT'>('CREATE');
  const [inlineCatalogTargetLine, setInlineCatalogTargetLine] = useState<number | null>(null);
  const [inlineEditingServiceId, setInlineEditingServiceId] = useState<number | null>(null);
  const [inlineNewCatOpen, setInlineNewCatOpen] = useState(false);
  const [inlineNewCatForm, setInlineNewCatForm] = useState({
    name: '',
    productionArea: 'Impressão digital',
    description: '',
  });
  const [inlineSrvForm, setInlineSrvForm] = useState({
    categoryId: 0,
    name: '',
    description: '',
    unit: 'm²',
    basePrice: 450,
    resellerPrice: 350,
    defaultDesignFee: 500,
  });
  const [savingInlineCatalog, setSavingInlineCatalog] = useState(false);

  // Modal: Ficha Técnica do Serviço
  const [recipeService, setRecipeService] = useState<ServiceItem | null>(null);
  const [recipeRows, setRecipeRows] = useState<
    Array<{ productId: number; quantityPerUnit: number; wastePercent: number }>
  >([]);

  // Calculadora embutida na página de vendas
  const [showCalculator, setShowCalculator] = useState(true);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [qRes, cRes, sRes, invRes] = await Promise.all([
        apiFetch<QuotationRow[]>('/api/quotations'),
        apiFetch<CustomerOption[]>('/api/customers'),
        apiFetch<{ categories: ServiceCategory[]; services: ServiceItem[] }>('/api/services'),
        apiFetch<{ products: ProductOption[] }>('/api/inventory'),
      ]);
      setQuotations(qRes);
      setCustomers(cRes);
      setServices(sRes.services);
      setCategories(sRes.categories);
      setProducts(invRes.products);
      if (cRes.length > 0 && selectedCustomerId === 0) {
        setSelectedCustomerId(cRes[0].id);
      }
      if (sRes.categories.length > 0 && srvForm.categoryId === 0) {
        setSrvForm((prev) => ({ ...prev, categoryId: sRes.categories[0].id }));
      }
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Falha ao carregar dados comerciais.');
    } finally {
      setLoading(false);
    }
  }, [notifyError, selectedCustomerId, srvForm.categoryId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const getServicePrice = (srv: ServiceItem, tier: PricingTier) => {
    if (tier === 'REVENDEDOR') {
      const rPrice = Number(srv.resellerPrice ?? 0);
      return rPrice > 0 ? rPrice : Number(srv.basePrice ?? 0);
    }
    return Number(srv.basePrice ?? 0);
  };

  const subtotal = lines.reduce(
    (s, l) => s + Math.max(0, l.quantity * l.unitPrice - l.discount),
    0
  );
  const appliedDesignFee = includeDesign ? Math.max(0, designFee) : 0;
  const grandTotal = Math.max(0, subtotal + appliedDesignFee - discountAmount);

  const openNewDoc = (mode: 'QUOTATION' | 'DIRECT_SALE', overrideTier?: PricingTier) => {
    setDocModalMode(mode);
    setInlineCatalogOpen(false);
    setInlineNewCatOpen(false);
    setLines([
      { serviceId: null, description: '', dimensions: '', quantity: 1, unitPrice: 0, discount: 0 },
    ]);
    setDiscountAmount(0);
    setNotes('');
    setPayNowAmount(0);
    setPayRef('');
    setIncludeDesign(false);
    setDesignFee(company?.defaultDesignFee ?? 500);
    if (overrideTier) {
      setPricingTier(overrideTier);
      if (customers.length > 0) {
        const matchingCust = customers.find(
          (c) =>
            ((c.customer_type ?? c.customerType) === 'REVENDEDOR'
              ? 'REVENDEDOR'
              : 'CLIENTE_FINAL') === overrideTier
        );
        setSelectedCustomerId((matchingCust || customers[0]).id);
      }
    } else if (customers.length > 0) {
      const firstCust = customers[0];
      setSelectedCustomerId(firstCust.id);
      const custTier =
        (firstCust.customer_type ?? firstCust.customerType) === 'REVENDEDOR'
          ? 'REVENDEDOR'
          : 'CLIENTE_FINAL';
      setPricingTier(custTier);
    } else {
      setPricingTier('CLIENTE_FINAL');
    }
  };

  const handleChangePricingTier = (tier: PricingTier) => {
    setPricingTier(tier);
    setLines((prev) =>
      prev.map((l) => {
        if (!l.serviceId) return l;
        const srv = services.find((s) => s.id === l.serviceId);
        return srv ? { ...l, unitPrice: getServicePrice(srv, tier) } : l;
      })
    );
  };

  const handleSelectCustomer = (custId: number) => {
    setSelectedCustomerId(custId);
    const cust = customers.find((c) => c.id === custId);
    if (cust) {
      const tier: PricingTier =
        (cust.customer_type ?? cust.customerType) === 'REVENDEDOR' ? 'REVENDEDOR' : 'CLIENTE_FINAL';
      handleChangePricingTier(tier);
    }
  };

  const handleSelectServiceLine = (index: number, serviceIdStr: string) => {
    const sid = serviceIdStr ? Number(serviceIdStr) : null;
    const srv = services.find((s) => s.id === sid);
    const isMeterSrv = srv ? usesMeters(srv.unit) : false;
    setLines((prev) =>
      prev.map((l, idx) =>
        idx === index
          ? {
              ...l,
              serviceId: sid,
              description: srv ? srv.name : l.description,
              unitPrice: srv ? getServicePrice(srv, pricingTier) : l.unitPrice,
              meterCalcOpen: isMeterSrv ? true : l.meterCalcOpen,
              measureUnit: l.measureUnit || 'm',
              pieces: l.pieces || 1,
            }
          : l
      )
    );
    if (srv && srv.defaultDesignFee > 0 && !includeDesign) {
      setDesignFee(srv.defaultDesignFee);
    }
  };

  const updateLineMeterCalc = (
    index: number,
    patch: Partial<Pick<LineDraft, 'widthInput' | 'heightInput' | 'measureUnit' | 'pieces'>>
  ) => {
    setLines((prev) =>
      prev.map((line, idx) => {
        if (idx !== index) return line;
        const next = { ...line, ...patch };
        const w = parseFloat((next.widthInput || '').replace(',', '.'));
        const h = parseFloat((next.heightInput || '').replace(',', '.'));
        const unit = next.measureUnit || 'm';
        const pieces = Math.max(1, Number(next.pieces || 1));

        if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
          const wM = unit === 'cm' ? w / 100 : w;
          const hM = unit === 'cm' ? h / 100 : h;
          const areaTotal = Math.round(wM * hM * pieces * 100) / 100;
          const dimText =
            pieces > 1
              ? `${next.widthInput}×${next.heightInput}${unit} (${pieces} un)`
              : `${next.widthInput}×${next.heightInput}${unit}`;
          return {
            ...next,
            dimensions: dimText,
            quantity: areaTotal,
          };
        }
        return next;
      })
    );
  };

  const handleCalculatorCreateDoc = (
    mode: 'QUOTATION' | 'DIRECT_SALE',
    payload: CalculatorTransferPayload
  ) => {
    openNewDoc(mode, payload.pricingTier);
    setIncludeDesign(payload.includeDesign);
    setDesignFee(
      payload.designFee > 0 ? payload.designFee : (company?.defaultDesignFee ?? 500)
    );
    setLines([
      {
        serviceId: payload.serviceId,
        description: payload.description,
        dimensions: payload.dimensions,
        quantity: payload.quantity,
        unitPrice: payload.unitPrice,
        discount: 0,
        meterCalcOpen: true,
        widthInput: payload.widthInput,
        heightInput: payload.heightInput,
        measureUnit: payload.measureUnit,
        pieces: payload.pieces,
      },
    ]);
  };

  const handleSubmitDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomerId) {
      notifyError('Seleccione ou registe um cliente primeiro.');
      return;
    }
    const validLines = lines.filter((l) => l.description.trim().length >= 2 && l.quantity > 0);
    if (validLines.length === 0) {
      notifyError('Adicione pelo menos um serviço válido.');
      return;
    }

    setSubmitting(true);
    try {
      if (docModalMode === 'QUOTATION') {
        await apiFetch('/api/quotations', {
          method: 'POST',
          body: JSON.stringify({
            customerId: selectedCustomerId,
            issueDate: todayISO(),
            validUntil,
            deliveryDeadline,
            paymentTerms,
            pricingTier,
            includeDesign,
            designFee: appliedDesignFee,
            discountAmount,
            notes,
            items: validLines,
          }),
        });
        notifySuccess('Orçamento criado com sucesso.');
      } else {
        const createdOrder = await apiFetch<{
          id: number;
          code: string;
          totalAmount: number;
          paidAmount: number;
        }>('/api/orders', {
          method: 'POST',
          body: JSON.stringify({
            customerId: selectedCustomerId,
            isDirectSale: true,
            deliveryDeadline,
            pricingTier,
            includeDesign,
            designFee: appliedDesignFee,
            discountAmount,
            paymentTerms,
            description: notes,
            initialPayment:
              payNowAmount > 0
                ? { amount: payNowAmount, method: payMethod, reference: payRef }
                : undefined,
            items: validLines,
          }),
        });
        setDocModalMode(null);
        if (onOpenCheckout && createdOrder.paidAmount + 0.01 < createdOrder.totalAmount) {
          notifySuccess(
            `Factura ${createdOrder.code} gerada. Finalize agora o pagamento total sem deixar pendentes.`
          );
          onOpenCheckout(createdOrder.id);
          return;
        }
        notifySuccess('Venda directa registada com sucesso.');
      }
      setDocModalMode(null);
      await loadAll();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao guardar documento.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConvertToOrder = async (q: QuotationRow) => {
    try {
      const order = await apiFetch<{ code: string }>(`/api/quotations/${q.id}/convert`, {
        method: 'POST',
      });
      notifySuccess(`Orçamento ${q.code} convertido na encomenda ${order.code}.`);
      await loadAll();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Falha ao converter orçamento.');
    }
  };

  const handleUpdateQuoteStatus = async (q: QuotationRow, status: string) => {
    try {
      await apiFetch(`/api/quotations/${q.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      notifySuccess(`Estado do orçamento ${q.code} actualizado para ${status}.`);
      await loadAll();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Falha ao actualizar estado.');
    }
  };

  const openCreateService = () => {
    setEditingService(null);
    setSrvModalNewCatOpen(false);
    setSrvModalNewCatName('');
    setSrvForm({
      categoryId:
        selectedCatalogCategoryId > 0 ? selectedCatalogCategoryId : categories[0]?.id || 0,
      name: '',
      description: '',
      unit: 'm²',
      basePrice: 0,
      resellerPrice: 0,
      defaultDesignFee: company?.defaultDesignFee ?? 500,
      active: true,
    });
    setServiceModalOpen(true);
  };

  const openEditService = (srv: ServiceItem) => {
    setEditingService(srv);
    setSrvModalNewCatOpen(false);
    setSrvModalNewCatName('');
    setSrvForm({
      categoryId: srv.categoryId,
      name: srv.name,
      description: srv.description || '',
      unit: srv.unit,
      basePrice: Number(srv.basePrice ?? 0),
      resellerPrice: Number(srv.resellerPrice ?? 0),
      defaultDesignFee: Number(srv.defaultDesignFee ?? 500),
      active: srv.active !== false,
    });
    setServiceModalOpen(true);
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      let targetCategoryId = srvForm.categoryId;
      if (srvModalNewCatOpen && srvModalNewCatName.trim().length >= 2) {
        const createdCat = await apiFetch<ServiceCategory>('/api/services/categories', {
          method: 'POST',
          body: JSON.stringify({
            name: srvModalNewCatName.trim(),
            productionArea: srvModalNewCatArea.trim() || 'Impressão digital',
            description: '',
          }),
        });
        targetCategoryId = createdCat.id;
      }

      if (!targetCategoryId) {
        notifyError('Seleccione ou crie um tipo de catálogo.');
        return;
      }

      const payload = { ...srvForm, categoryId: targetCategoryId };
      if (editingService) {
        await apiFetch(`/api/services/${editingService.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        notifySuccess('Serviço actualizado com sucesso.');
      } else {
        await apiFetch('/api/services', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        notifySuccess('Serviço adicionado ao catálogo.');
      }
      setServiceModalOpen(false);
      setEditingService(null);
      setSrvModalNewCatOpen(false);
      await loadAll();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao guardar serviço.');
    }
  };

  const handleToggleServiceActive = async (srv: ServiceItem) => {
    try {
      await apiFetch(`/api/services/${srv.id}/toggle`, { method: 'PATCH' });
      notifySuccess(
        srv.active === false
          ? `Serviço "${srv.name}" reactivado no catálogo.`
          : `Serviço "${srv.name}" desactivado do catálogo.`
      );
      await loadAll();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao alterar estado do serviço.');
    }
  };

  const handleDeleteService = async (srv: ServiceItem) => {
    try {
      const res = await apiFetch<{ ok: boolean; archived?: boolean; message?: string }>(
        `/api/services/${srv.id}`,
        { method: 'DELETE' }
      );
      notifySuccess(res.message || `Serviço "${srv.name}" removido do catálogo.`);
      await loadAll();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao eliminar serviço.');
    }
  };

  const openCreateCategory = () => {
    setEditingCategory(null);
    setCatForm({
      name: '',
      productionArea: 'Impressão digital',
      description: '',
    });
    setCategoryModalOpen(true);
  };

  const openEditCategory = (cat: ServiceCategory) => {
    setEditingCategory(cat);
    setCatForm({
      name: cat.name,
      productionArea: cat.productionArea || 'Impressão digital',
      description: cat.description || '',
    });
    setCategoryModalOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingCategory) {
        await apiFetch(`/api/services/categories/${editingCategory.id}`, {
          method: 'PUT',
          body: JSON.stringify(catForm),
        });
        notifySuccess('Tipo de catálogo actualizado.');
      } else {
        await apiFetch('/api/services/categories', {
          method: 'POST',
          body: JSON.stringify(catForm),
        });
        notifySuccess('Novo tipo de catálogo cadastrado.');
      }
      setCategoryModalOpen(false);
      setEditingCategory(null);
      await loadAll();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao guardar tipo de catálogo.');
    }
  };

  const handleDeleteCategory = async (cat: ServiceCategory) => {
    try {
      await apiFetch(`/api/services/categories/${cat.id}`, { method: 'DELETE' });
      if (selectedCatalogCategoryId === cat.id) {
        setSelectedCatalogCategoryId(0);
      }
      notifySuccess(`Tipo de catálogo "${cat.name}" eliminado.`);
      await loadAll();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao eliminar tipo de catálogo.');
    }
  };

  // Handlers para personalização/cadastro inline dentro de Nova Venda Directa / Novo Orçamento
  const openInlineCatalogCreate = (lineIndex: number | null = null) => {
    const lineRef = lineIndex !== null ? lines[lineIndex] : null;
    setInlineCatalogMode('CREATE');
    setInlineCatalogTargetLine(lineIndex);
    setInlineEditingServiceId(null);
    setInlineNewCatOpen(categories.length === 0);
    setInlineNewCatForm({
      name: '',
      productionArea: 'Impressão digital',
      description: '',
    });
    setInlineSrvForm({
      categoryId: categories[0]?.id || 0,
      name: lineRef?.description || '',
      description: '',
      unit: lineRef?.meterCalcOpen ? 'm²' : 'Unidade',
      basePrice: lineRef && lineRef.unitPrice > 0 ? lineRef.unitPrice : 450,
      resellerPrice: 350,
      defaultDesignFee: company?.defaultDesignFee ?? 500,
    });
    setInlineCatalogOpen(true);
  };

  const openInlineCatalogEdit = (lineIndex: number, srv: ServiceItem) => {
    setInlineCatalogMode('EDIT');
    setInlineCatalogTargetLine(lineIndex);
    setInlineEditingServiceId(srv.id);
    setInlineNewCatOpen(false);
    setInlineSrvForm({
      categoryId: srv.categoryId,
      name: srv.name,
      description: srv.description || '',
      unit: srv.unit,
      basePrice: Number(srv.basePrice ?? 0),
      resellerPrice: Number(srv.resellerPrice ?? 0),
      defaultDesignFee: Number(srv.defaultDesignFee ?? 500),
    });
    setInlineCatalogOpen(true);
  };

  const handleCreateInlineCategory = async () => {
    if (inlineNewCatForm.name.trim().length < 2) {
      notifyError('Indique o nome do novo tipo de catálogo.');
      return;
    }
    setSavingInlineCatalog(true);
    try {
      const created = await apiFetch<ServiceCategory>('/api/services/categories', {
        method: 'POST',
        body: JSON.stringify(inlineNewCatForm),
      });
      await loadAll();
      setInlineSrvForm((p) => ({ ...p, categoryId: created.id }));
      setInlineNewCatOpen(false);
      setInlineNewCatForm({ name: '', productionArea: 'Impressão digital', description: '' });
      notifySuccess(`Tipo de catálogo "${created.name}" adicionado.`);
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao criar tipo de catálogo.');
    } finally {
      setSavingInlineCatalog(false);
    }
  };

  const handleSaveInlineCatalog = async () => {
    if (inlineSrvForm.name.trim().length < 2) {
      notifyError('Indique o nome do serviço/catálogo.');
      return;
    }
    if (!inlineSrvForm.unit.trim()) {
      notifyError('Indique a unidade de venda.');
      return;
    }

    setSavingInlineCatalog(true);
    try {
      let targetCategoryId = inlineSrvForm.categoryId;
      if (inlineNewCatOpen && inlineNewCatForm.name.trim().length >= 2) {
        const createdCat = await apiFetch<ServiceCategory>('/api/services/categories', {
          method: 'POST',
          body: JSON.stringify(inlineNewCatForm),
        });
        targetCategoryId = createdCat.id;
      }

      if (!targetCategoryId) {
        notifyError('Seleccione ou crie primeiro um tipo de catálogo.');
        setSavingInlineCatalog(false);
        return;
      }

      const payload = {
        ...inlineSrvForm,
        categoryId: targetCategoryId,
        active: true,
      };

      const saved =
        inlineCatalogMode === 'EDIT' && inlineEditingServiceId
          ? await apiFetch<ServiceItem>(`/api/services/${inlineEditingServiceId}`, {
              method: 'PUT',
              body: JSON.stringify(payload),
            })
          : await apiFetch<ServiceItem>('/api/services', {
              method: 'POST',
              body: JSON.stringify(payload),
            });

      await loadAll();

      const appliedPrice = getServicePrice(saved, pricingTier);
      const isMeterSrv = usesMeters(saved.unit);

      setLines((prev) =>
        prev.map((l, i) => {
          const shouldUpdate =
            inlineCatalogMode === 'EDIT'
              ? i === inlineCatalogTargetLine || l.serviceId === saved.id
              : i === (inlineCatalogTargetLine ?? prev.length - 1);
          if (!shouldUpdate) return l;
          return {
            ...l,
            serviceId: saved.id,
            description: saved.name,
            unitPrice: appliedPrice,
            meterCalcOpen: isMeterSrv ? true : l.meterCalcOpen,
            measureUnit: l.measureUnit || 'm',
            pieces: l.pieces || 1,
          };
        })
      );

      notifySuccess(
        inlineCatalogMode === 'EDIT'
          ? `Preço/dados de "${saved.name}" actualizados no catálogo e aplicados.`
          : `"${saved.name}" cadastrado no catálogo e aplicado à venda.`
      );
      setInlineCatalogOpen(false);
      setInlineNewCatOpen(false);
      setInlineEditingServiceId(null);
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao guardar no catálogo.');
    } finally {
      setSavingInlineCatalog(false);
    }
  };

  const openRecipeModal = (srv: ServiceItem) => {
    setRecipeService(srv);
    setRecipeRows(
      srv.recipes.map((r) => ({
        productId: r.productId,
        quantityPerUnit: r.quantityPerUnit,
        wastePercent: r.wastePercent,
      }))
    );
  };

  const saveRecipes = async () => {
    if (!recipeService) return;
    try {
      await apiFetch(`/api/services/${recipeService.id}/recipes`, {
        method: 'POST',
        body: JSON.stringify({ items: recipeRows.filter((r) => r.productId > 0) }),
      });
      notifySuccess(`Ficha técnica de "${recipeService.name}" guardada.`);
      setRecipeService(null);
      await loadAll();
    } catch (err: unknown) {
      notifyError(err instanceof Error ? err.message : 'Erro ao guardar ficha técnica.');
    }
  };

  const canWrite = hasRole(['ADMINISTRADOR', 'GERENTE', 'COMERCIAL']);
  const canDeleteCatalog = hasRole(['ADMINISTRADOR', 'GERENTE']);

  const activeServices = services.filter((s) => s.active !== false);
  const filteredCatalogServices = services.filter((s) => {
    if (!showInactiveServices && s.active === false) return false;
    if (selectedCatalogCategoryId > 0 && s.categoryId !== selectedCatalogCategoryId) return false;
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return true;
    return `${s.code} ${s.name} ${s.description || ''} ${s.categoryName || ''}`
      .toLowerCase()
      .includes(q);
  });

  const groupedActiveCatalog = categories
    .map((cat) => ({
      category: cat,
      items: activeServices.filter((s) => s.categoryId === cat.id),
    }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('quotations')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'quotations' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Orçamentos &amp; Vendas
          </button>
          <button
            type="button"
            onClick={() => setTab('services')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'services' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Catálogo de Serviços &amp; Fichas Técnicas
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (tab !== 'quotations') {
                setTab('quotations');
                setShowCalculator(true);
              } else {
                setShowCalculator((v) => !v);
              }
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'quotations' && showCalculator
                ? 'border-blue-300 bg-blue-50 text-blue-700'
                : 'border-slate-200 text-slate-700 hover:border-blue-300 hover:text-blue-700'
            }`}
          >
            <Calculator className="w-3.5 h-3.5" />
            Calculadora m²
          </button>
          {canWrite && (
            <>
              <button
                type="button"
                onClick={() => openNewDoc('QUOTATION')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Novo Orçamento
              </button>
              <button
                type="button"
                onClick={() => openNewDoc('DIRECT_SALE')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-blue-700 text-blue-700 hover:bg-blue-50 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                Venda Directa
              </button>
              {tab === 'services' && (
                <>
                  <button
                    type="button"
                    onClick={openCreateCategory}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 text-slate-700 hover:border-blue-300 hover:text-blue-700 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    Novo Tipo de Catálogo
                  </button>
                  <button
                    type="button"
                    onClick={openCreateService}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Novo Serviço no Catálogo
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* Tab 1: Quotations */}
      {tab === 'quotations' && (
        <div className="space-y-6">
          {showCalculator && (
            <QuotationCalculator
              categories={categories}
              services={services}
              defaultDesignFee={company?.defaultDesignFee ?? 500}
              canWrite={canWrite}
              onCreateDocument={handleCalculatorCreateDoc}
              onManageCatalog={() => setTab('services')}
            />
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Código</th>
                  <th className="py-3 px-4">Cliente</th>
                  <th className="py-3 px-4">Emissão / Validade</th>
                  <th className="py-3 px-4">Serviços</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4">Estado</th>
                  <th className="py-3 px-4 text-right">Acções</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-xs text-slate-400">
                      A carregar orçamentos...
                    </td>
                  </tr>
                ) : quotations.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-slate-500">
                      Nenhum orçamento registado. Clique em &quot;Novo Orçamento&quot; para emitir o primeiro.
                    </td>
                  </tr>
                ) : (
                  quotations.map((q) => (
                    <tr key={q.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono-num text-xs font-semibold text-blue-700 whitespace-nowrap">
                        {q.code}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{q.customer?.name || '—'}</p>
                        <p className="text-xs text-slate-500">
                          {q.customer?.phone} ·{' '}
                          <span
                            className={
                              q.pricingTier === 'REVENDEDOR' ? 'text-blue-700 font-medium' : ''
                            }
                          >
                            {q.pricingTier === 'REVENDEDOR' ? 'Revendedor' : 'Cliente Final'}
                          </span>
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDatePT(q.issueDate)} · Val: {formatDatePT(q.validUntil)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-xs truncate">
                        {q.items.map((i) => i.description).join(', ')}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <p className="font-mono-num font-semibold text-slate-900">
                          {formatMZN(q.totalAmount)}
                        </p>
                        {q.includeDesign && (q.designFee || 0) > 0 && (
                          <p className="text-[11px] text-slate-500 font-mono-num">
                            Incl. Design: {formatMZN(q.designFee || 0)}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                        <span
                          className={
                            q.status === 'CONVERTIDO' || q.status === 'APROVADO'
                              ? 'text-emerald-700'
                              : q.status === 'CANCELADO' || q.status === 'REJEITADO'
                                ? 'text-red-700'
                                : 'text-blue-700'
                          }
                        >
                          {q.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              generateQuotationPDF({
                                company,
                                code: q.code,
                                issueDate: q.issueDate,
                                validUntil: q.validUntil,
                                deliveryDeadline: q.deliveryDeadline,
                                paymentTerms: q.paymentTerms,
                                pricingTier: q.pricingTier,
                                includeDesign: q.includeDesign,
                                designFee: q.designFee,
                                notes: q.notes,
                                subtotal: q.subtotal,
                                discountAmount: q.discountAmount,
                                totalAmount: q.totalAmount,
                                customer: q.customer,
                                items: q.items,
                              })
                            }
                            title="Exportar PDF"
                            className="p-1.5 rounded border border-slate-200 text-slate-600 hover:text-blue-700 hover:border-blue-300 cursor-pointer"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                          </button>

                          <a
                            href={buildWhatsAppLink(
                              q.customer?.whatsapp || q.customer?.phone,
                              `Olá ${q.customer?.name || ''}, segue o Orçamento ${q.code} da NELLP CHUZUAY no valor de ${formatMZN(q.totalAmount)}. Validade: ${formatDatePT(q.validUntil)}.`
                            )}
                            target="_blank"
                            rel="noreferrer"
                            title="Partilhar no WhatsApp"
                            className="p-1.5 rounded border border-slate-200 text-emerald-700 hover:bg-emerald-50"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </a>

                          {canWrite && q.convertedOrderId && onOpenCheckout && (
                            <button
                              type="button"
                              onClick={() => onOpenCheckout(q.convertedOrderId)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-blue-200 text-blue-700 hover:bg-blue-50 rounded cursor-pointer whitespace-nowrap"
                            >
                              <CreditCard className="w-3 h-3" />
                              Pagar Factura
                            </button>
                          )}

                          {canWrite && !q.convertedOrderId && q.status !== 'CANCELADO' && (
                            <>
                              {q.status === 'ENVIADO' && (
                                <button
                                  type="button"
                                  onClick={() => handleUpdateQuoteStatus(q, 'APROVADO')}
                                  className="px-2 py-1 text-xs font-medium text-emerald-700 border border-emerald-200 rounded hover:bg-emerald-50 cursor-pointer"
                                >
                                  Aprovar
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleConvertToOrder(q)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-blue-700 text-white rounded hover:bg-blue-800 cursor-pointer"
                              >
                                <ArrowRightLeft className="w-3 h-3" />
                                Converter
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
        </div>
      )}

      {/* Tab 2: Services Catalog */}
      {tab === 'services' && (
        <div className="space-y-5">
          {/* Painel de Tipos de Catálogo (Categorias) */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-semibold text-sm text-slate-900">
                  Tipos de Catálogo (Categorias de Serviços)
                </h3>
                <p className="text-xs text-slate-500">
                  Cadastre os tipos de catálogo fornecidos pela empresa e actualize livremente os serviços e preços a qualquer momento.
                </p>
              </div>
              {canWrite && (
                <button
                  type="button"
                  onClick={openCreateCategory}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-blue-200 text-blue-700 hover:bg-blue-50 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  Adicionar Tipo de Catálogo
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedCatalogCategoryId(0)}
                className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                  selectedCatalogCategoryId === 0
                    ? 'border-blue-700 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                }`}
              >
                Todos os Catálogos ({services.filter((s) => showInactiveServices || s.active !== false).length})
              </button>
              {categories.map((cat) => {
                const count = services.filter(
                  (s) => s.categoryId === cat.id && (showInactiveServices || s.active !== false)
                ).length;
                const isSelected = selectedCatalogCategoryId === cat.id;
                return (
                  <div
                    key={cat.id}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                      isSelected
                        ? 'border-blue-700 bg-blue-50 text-blue-700'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedCatalogCategoryId(cat.id)}
                      className="text-left cursor-pointer"
                    >
                      <span className="font-medium">{cat.name}</span>
                      <span className="ml-1.5 text-[11px] text-slate-500 font-mono-num">
                        ({count})
                      </span>
                    </button>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => openEditCategory(cat)}
                        title={`Editar tipo "${cat.name}"`}
                        className="p-0.5 text-slate-400 hover:text-blue-700 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                    )}
                    {canDeleteCatalog && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(cat)}
                        title={`Eliminar tipo "${cat.name}"`}
                        className="p-0.5 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Barra de pesquisa & tabela de serviços */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Pesquisar serviço no catálogo..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showInactiveServices}
                    onChange={(e) => setShowInactiveServices(e.target.checked)}
                    className="rounded border-slate-300 text-blue-700"
                  />
                  Mostrar serviços desactivados
                </label>
                {canWrite && (
                  <button
                    type="button"
                    onClick={openCreateService}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Cadastrar Serviço
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Código</th>
                    <th className="py-3 px-4">Serviço</th>
                    <th className="py-3 px-4">Tipo de Catálogo</th>
                    <th className="py-3 px-4">Unidade</th>
                    <th className="py-3 px-4 text-right">Cliente Final</th>
                    <th className="py-3 px-4 text-right">Revendedor</th>
                    <th className="py-3 px-4 text-right">Design</th>
                    <th className="py-3 px-4">Ficha Técnica</th>
                    <th className="py-3 px-4 text-right">Configurar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredCatalogServices.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-xs text-slate-500">
                        Nenhum serviço encontrado para este filtro. Clique em &quot;Cadastrar Serviço&quot; para adicionar ao catálogo.
                      </td>
                    </tr>
                  ) : (
                    filteredCatalogServices.map((s) => (
                      <tr
                        key={s.id}
                        className={`hover:bg-slate-50/70 ${s.active === false ? 'opacity-60' : ''}`}
                      >
                        <td className="py-3 px-4 font-mono-num text-xs font-semibold text-blue-700 whitespace-nowrap">
                          {s.code}
                          {s.active === false && (
                            <span className="block text-[10px] font-normal text-slate-500">
                              Inactivo
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900">{s.name}</p>
                          {s.description && <p className="text-xs text-slate-500">{s.description}</p>}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          <p className="font-medium text-slate-800">{s.categoryName}</p>
                          {s.productionArea && (
                            <p className="text-[11px] text-slate-500">{s.productionArea}</p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">{s.unit}</td>
                        <td className="py-3 px-4 text-right font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                          {formatMZN(s.basePrice)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num font-semibold text-blue-700 whitespace-nowrap">
                          {formatMZN(s.resellerPrice ?? 0)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-600 whitespace-nowrap">
                          {formatMZN(s.defaultDesignFee ?? 500)}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          {s.recipes.length > 0
                            ? s.recipes
                                .map((r) => `${r.productName} (${r.quantityPerUnit} ${r.productUnit})`)
                                .join(' · ')
                            : 'Sem ficha definida'}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canWrite && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditService(s)}
                                  title="Editar Serviço / Alterar Preço"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:border-blue-300 hover:text-blue-700 cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  Editar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleServiceActive(s)}
                                  title={
                                    s.active === false
                                      ? 'Reactivar no catálogo'
                                      : 'Desactivar do catálogo'
                                  }
                                  className="p-1.5 border border-slate-200 rounded-lg text-slate-600 hover:text-blue-700 hover:border-blue-300 cursor-pointer"
                                >
                                  <Power className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => openRecipeModal(s)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:border-blue-300 hover:text-blue-700 cursor-pointer"
                            >
                              <Wrench className="w-3.5 h-3.5" />
                              Ficha Técnica
                            </button>
                            {canDeleteCatalog && (
                              <button
                                type="button"
                                onClick={() => handleDeleteService(s)}
                                title="Eliminar serviço"
                                className="p-1.5 border border-slate-200 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Novo Orçamento / Venda Directa */}
      <Modal
        open={docModalMode !== null}
        onClose={() => setDocModalMode(null)}
        title={docModalMode === 'QUOTATION' ? 'Novo Orçamento' : 'Nova Venda Directa'}
        subtitle="Seleccione a tabela (Cliente Final ou Revendedor), dimensões em m² e taxa de design quando aplicável."
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={handleSubmitDoc} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
            <div className="sm:col-span-5">
              <label className="block text-xs font-medium text-slate-700 mb-1">Cliente *</label>
              <select
                value={selectedCustomerId}
                onChange={(e) => handleSelectCustomer(Number(e.target.value))}
                required
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value={0}>Seleccionar cliente...</option>
                {customers.map((c) => {
                  const cTier =
                    (c.customer_type ?? c.customerType) === 'REVENDEDOR'
                      ? 'Revendedor'
                      : 'Cliente Final';
                  return (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name} ({cTier})
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tabela de Preços
              </label>
              <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => handleChangePricingTier('CLIENTE_FINAL')}
                  className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    pricingTier === 'CLIENTE_FINAL'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Cliente Final
                </button>
                <button
                  type="button"
                  onClick={() => handleChangePricingTier('REVENDEDOR')}
                  className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    pricingTier === 'REVENDEDOR'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Revendedor
                </button>
              </div>
            </div>

            {docModalMode === 'QUOTATION' ? (
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Validade</label>
                <input
                  type="date"
                  value={validUntil}
                  onChange={(e) => setValidUntil(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            ) : (
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Prazo de Entrega
                </label>
                <input
                  type="date"
                  value={deliveryDeadline}
                  onChange={(e) => setDeliveryDeadline(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">Itens / Serviços</span>
              <div className="flex flex-wrap items-center gap-3">
                {canWrite && (
                  <button
                    type="button"
                    onClick={() =>
                      inlineCatalogOpen
                        ? setInlineCatalogOpen(false)
                        : openInlineCatalogCreate(0)
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border cursor-pointer whitespace-nowrap ${
                      inlineCatalogOpen
                        ? 'border-blue-700 bg-blue-50 text-blue-700'
                        : 'border-slate-200 text-slate-700 hover:border-blue-300 hover:text-blue-700'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    Personalizar / Cadastrar Catálogo
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setLines((prev) => [
                      ...prev,
                      {
                        serviceId: null,
                        description: '',
                        dimensions: '',
                        quantity: 1,
                        unitPrice: 0,
                        discount: 0,
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" /> Adicionar linha
                </button>
              </div>
            </div>

            {/* Painel Inline de Cadastro / Personalização de Catálogos e Tipos de Catálogo */}
            {inlineCatalogOpen && (
              <div className="p-4 bg-blue-50/50 border border-blue-200 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-blue-200/70">
                  <div>
                    <p className="text-xs font-semibold text-blue-900">
                      {inlineCatalogMode === 'EDIT'
                        ? `Actualizar Serviço no Catálogo (${inlineSrvForm.name})`
                        : 'Cadastrar Novo Serviço ou Alterar Catálogo'}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      Defina ou altere o tipo de catálogo, preço de cliente final e revendedor sem perder a venda em curso.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {inlineCatalogMode === 'EDIT' && (
                      <button
                        type="button"
                        onClick={() => openInlineCatalogCreate(inlineCatalogTargetLine)}
                        className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer"
                      >
                        + Criar novo serviço
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setInlineCatalogOpen(false)}
                      className="p-1 text-slate-500 hover:text-slate-800 rounded cursor-pointer"
                      aria-label="Fechar personalização de catálogo"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                  <div className="sm:col-span-5">
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-medium text-slate-700">
                        Tipo de Catálogo *
                      </label>
                      <button
                        type="button"
                        onClick={() => setInlineNewCatOpen((v) => !v)}
                        className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer"
                      >
                        {inlineNewCatOpen ? 'Escolher existente' : '+ Novo tipo'}
                      </button>
                    </div>
                    {!inlineNewCatOpen ? (
                      <select
                        value={inlineSrvForm.categoryId}
                        onChange={(e) =>
                          setInlineSrvForm((p) => ({ ...p, categoryId: Number(e.target.value) }))
                        }
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                      >
                        <option value={0}>Seleccionar tipo de catálogo...</option>
                        {categories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name} ({cat.productionArea})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="grid grid-cols-1 gap-1.5">
                        <input
                          type="text"
                          value={inlineNewCatForm.name}
                          onChange={(e) =>
                            setInlineNewCatForm((p) => ({ ...p, name: e.target.value }))
                          }
                          placeholder="Nome do tipo (ex: Impressão Digital)"
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-blue-300 rounded-md"
                        />
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            list="production-areas-list"
                            value={inlineNewCatForm.productionArea}
                            onChange={(e) =>
                              setInlineNewCatForm((p) => ({
                                ...p,
                                productionArea: e.target.value,
                              }))
                            }
                            placeholder="Área de produção"
                            className="flex-1 px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-md"
                          />
                          <button
                            type="button"
                            disabled={savingInlineCatalog}
                            onClick={handleCreateInlineCategory}
                            className="px-2.5 py-1 text-[11px] font-medium bg-slate-900 text-white rounded-md cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            Criar Tipo
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Nome do Serviço / Catálogo *
                    </label>
                    <input
                      type="text"
                      value={inlineSrvForm.name}
                      onChange={(e) => setInlineSrvForm((p) => ({ ...p, name: e.target.value }))}
                      placeholder="Ex: Vinil Impresso / Lona / Caneca"
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Unidade *
                    </label>
                    <input
                      type="text"
                      list="service-units-list"
                      value={inlineSrvForm.unit}
                      onChange={(e) => setInlineSrvForm((p) => ({ ...p, unit: e.target.value }))}
                      placeholder="m², Unidade, Metro..."
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Cliente Final (MZN)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={inlineSrvForm.basePrice}
                      onChange={(e) =>
                        setInlineSrvForm((p) => ({
                          ...p,
                          basePrice: Number(e.target.value) || 0,
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Revendedor (MZN)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={inlineSrvForm.resellerPrice}
                      onChange={(e) =>
                        setInlineSrvForm((p) => ({
                          ...p,
                          resellerPrice: Number(e.target.value) || 0,
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Design (MZN)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={inlineSrvForm.defaultDesignFee}
                      onChange={(e) =>
                        setInlineSrvForm((p) => ({
                          ...p,
                          defaultDesignFee: Number(e.target.value) || 0,
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Descrição (opcional)
                    </label>
                    <input
                      type="text"
                      value={inlineSrvForm.description}
                      onChange={(e) =>
                        setInlineSrvForm((p) => ({ ...p, description: e.target.value }))
                      }
                      placeholder="Especificação técnica..."
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                  <div className="sm:col-span-3 flex justify-end">
                    <button
                      type="button"
                      disabled={savingInlineCatalog}
                      onClick={handleSaveInlineCatalog}
                      className="w-full px-3 py-1.5 text-xs font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-md cursor-pointer whitespace-nowrap disabled:opacity-50"
                    >
                      {savingInlineCatalog
                        ? 'A guardar...'
                        : inlineCatalogMode === 'EDIT'
                          ? 'Actualizar e Aplicar'
                          : 'Guardar no Catálogo'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {lines.map((line, idx) => {
              const selectedSrv = services.find((s) => s.id === line.serviceId) || null;
              const isMeterLine = selectedSrv ? usesMeters(selectedSrv.unit) : false;
              const showCalc = Boolean(line.meterCalcOpen || isMeterLine);
              const lineTotal = Math.max(0, line.quantity * line.unitPrice - line.discount);

              return (
                <div
                  key={idx}
                  className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                    <div className="sm:col-span-3">
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] text-slate-500">Catálogo</label>
                        {canWrite && (
                          <span className="inline-flex items-center gap-2">
                            {selectedSrv && (
                              <button
                                type="button"
                                onClick={() => openInlineCatalogEdit(idx, selectedSrv)}
                                title="Alterar preço ou dados deste catálogo"
                                className="text-[10px] font-medium text-slate-600 hover:text-blue-700 cursor-pointer"
                              >
                                Editar preço
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openInlineCatalogCreate(idx)}
                              title="Adicionar novo serviço ao catálogo"
                              className="text-[10px] font-semibold text-blue-700 hover:underline cursor-pointer"
                            >
                              + Novo
                            </button>
                          </span>
                        )}
                      </div>
                      <select
                        value={line.serviceId ?? ''}
                        onChange={(e) => handleSelectServiceLine(idx, e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                      >
                        <option value="">Personalizado</option>
                        {groupedActiveCatalog.map((group) => (
                          <optgroup key={group.category.id} label={group.category.name}>
                            {group.items.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} ({formatMZN(getServicePrice(s, pricingTier))}/{s.unit})
                              </option>
                            ))}
                          </optgroup>
                        ))}
                        {selectedSrv && selectedSrv.active === false && (
                          <option value={selectedSrv.id}>
                            {selectedSrv.name} (Inactivo · {formatMZN(getServicePrice(selectedSrv, pricingTier))}/{selectedSrv.unit})
                          </option>
                        )}
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] text-slate-500 mb-1">Descrição *</label>
                      <input
                        type="text"
                        required
                        value={line.description}
                        onChange={(e) =>
                          setLines((p) =>
                            p.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x))
                          )
                        }
                        placeholder="Ex: Vinil impresso 3x2m"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-slate-500 mb-1">
                        Dimensões (ex: 3x2)
                      </label>
                      <input
                        type="text"
                        value={line.dimensions}
                        onChange={(e) => {
                          const val = e.target.value;
                          const autoArea = parseAreaM2(val);
                          setLines((p) =>
                            p.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    dimensions: val,
                                    quantity:
                                      autoArea !== null && (isMeterLine || x.meterCalcOpen)
                                        ? autoArea
                                        : x.quantity,
                                  }
                                : x
                            )
                          );
                        }}
                        placeholder="Ex: 3x2m ou 300x200cm"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                      />
                    </div>
                    <div className="sm:col-span-1">
                      <label className="block text-[11px] text-slate-500 mb-1">Qtd / m²</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={line.quantity}
                        onChange={(e) =>
                          setLines((p) =>
                            p.map((x, i) =>
                              i === idx ? { ...x, quantity: Number(e.target.value) || 0 } : x
                            )
                          )
                        }
                        className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-slate-500 mb-1">
                        Preço Unit. (MZN)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.unitPrice}
                        onChange={(e) =>
                          setLines((p) =>
                            p.map((x, i) =>
                              i === idx ? { ...x, unitPrice: Number(e.target.value) || 0 } : x
                            )
                          )
                        }
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-1 flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setLines((p) =>
                            p.map((x, i) =>
                              i === idx ? { ...x, meterCalcOpen: !showCalc } : x
                            )
                          )
                        }
                        title="Calculadora de Metros (m²)"
                        className={`p-1.5 rounded border cursor-pointer ${
                          showCalc
                            ? 'bg-blue-50 border-blue-300 text-blue-700'
                            : 'bg-white border-slate-200 text-slate-600 hover:text-blue-700'
                        }`}
                      >
                        <Calculator className="w-3.5 h-3.5" />
                      </button>
                      {lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setLines((p) => p.filter((_, i) => i !== idx))}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                          aria-label="Remover linha"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Calculadora automática de área em m² para produtos que usam metros */}
                  {showCalc && (
                    <div className="pt-2.5 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-12 gap-2 items-end text-xs">
                      <div className="col-span-2 sm:col-span-3 flex items-center gap-1.5 text-[11px] font-medium text-blue-700 pb-1.5">
                        <Calculator className="w-3.5 h-3.5 shrink-0" />
                        <span>Calculadora de Área (m²)</span>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-slate-500 mb-0.5">Largura</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={line.widthInput ?? ''}
                          onChange={(e) =>
                            updateLineMeterCalc(idx, { widthInput: e.target.value })
                          }
                          placeholder="0,00"
                          className="w-full px-2 py-1 text-xs bg-white border border-slate-200 rounded tabular-nums"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-slate-500 mb-0.5">
                          Altura / Comp.
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={line.heightInput ?? ''}
                          onChange={(e) =>
                            updateLineMeterCalc(idx, { heightInput: e.target.value })
                          }
                          placeholder="0,00"
                          className="w-full px-2 py-1 text-xs bg-white border border-slate-200 rounded tabular-nums"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-slate-500 mb-0.5">Unidade</label>
                        <select
                          value={line.measureUnit || 'm'}
                          onChange={(e) =>
                            updateLineMeterCalc(idx, {
                              measureUnit: e.target.value as 'm' | 'cm',
                            })
                          }
                          className="w-full px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                        >
                          <option value="m">Metros (m)</option>
                          <option value="cm">Centímetros (cm)</option>
                        </select>
                      </div>
                      <div className="sm:col-span-1">
                        <label className="block text-[10px] text-slate-500 mb-0.5">Peças</label>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={line.pieces ?? 1}
                          onChange={(e) =>
                            updateLineMeterCalc(idx, {
                              pieces: Math.max(1, Number(e.target.value) || 1),
                            })
                          }
                          title="Quantidade de peças"
                          className="w-full px-2 py-1 text-xs bg-white border border-slate-200 rounded tabular-nums"
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-2 text-right font-mono-num text-[11px] text-slate-700 whitespace-nowrap pb-1">
                        <strong>{formatNumber(line.quantity)} m²</strong> ·{' '}
                        <span className="text-blue-700 font-semibold">
                          {formatMZN(lineTotal)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Taxa de Design */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-4">
            <label className="inline-flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeDesign}
                onChange={(e) => setIncludeDesign(e.target.checked)}
                className="rounded border-slate-300 text-blue-700 focus:ring-blue-700"
              />
              <div>
                <p className="text-xs font-semibold text-slate-900">
                  Incluir Taxa de Design (em caso de necessidade de designer)
                </p>
                <p className="text-[11px] text-slate-500">
                  Valor padrão da gráfica: {formatMZN(company?.defaultDesignFee ?? 500)}
                </p>
              </div>
            </label>

            <div className="flex items-center gap-2">
              <label className="text-xs font-medium text-slate-700 whitespace-nowrap">
                Taxa de Design (MZN):
              </label>
              <input
                type="number"
                min="0"
                step="1"
                disabled={!includeDesign}
                value={designFee}
                onChange={(e) => setDesignFee(Number(e.target.value) || 0)}
                className="w-32 px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg tabular-nums disabled:opacity-50"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Condições de Pagamento
              </label>
              <input
                type="text"
                value={paymentTerms}
                onChange={(e) => setPaymentTerms(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Desconto Global (MZN)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={discountAmount}
                onChange={(e) => setDiscountAmount(Number(e.target.value) || 0)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
          </div>

          {docModalMode === 'DIRECT_SALE' && (
            <div className="p-4 bg-blue-50/60 border border-blue-200 rounded-lg space-y-3">
              <p className="text-xs text-blue-900">
                Ao avançar sem liquidação integral, o sistema abre automaticamente a página de{' '}
                <strong>Finalização de Pagamento da Factura</strong> para concluir o pagamento sem deixar valores pendentes.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Valor Recebido Agora (MZN)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    max={grandTotal}
                    value={payNowAmount}
                    onChange={(e) => setPayNowAmount(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Método de Pagamento
                  </label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  >
                    <option>Numerário</option>
                    <option>M-Pesa</option>
                    <option>e-Mola</option>
                    <option>Transferência Bancária</option>
                    <option>POS / Cartão</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Referência / Comprovativo
                  </label>
                  <input
                    type="text"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="ID transacção"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Observações</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-slate-200">
            <div className="text-xs text-slate-600 space-y-0.5">
              <p>
                Serviços: <strong className="font-mono-num">{formatMZN(subtotal)}</strong>
                {appliedDesignFee > 0 && (
                  <>
                    {' · '}Design: <strong className="font-mono-num">{formatMZN(appliedDesignFee)}</strong>
                  </>
                )}
                {discountAmount > 0 && (
                  <>
                    {' · '}Desconto: <strong className="font-mono-num">-{formatMZN(discountAmount)}</strong>
                  </>
                )}
              </p>
              <p className="text-sm">
                <span className="text-slate-500">Total Calculado: </span>
                <span className="font-mono-num font-bold text-lg text-blue-700">
                  {formatMZN(grandTotal)}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDocModalMode(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {submitting
                  ? 'A guardar...'
                  : docModalMode === 'QUOTATION'
                    ? 'Emitir Orçamento'
                    : payNowAmount + 0.01 >= grandTotal && grandTotal > 0
                      ? 'Registar Venda Paga'
                      : 'Avançar para Pagamento'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Datalists partilhadas para Áreas de Produção e Unidades */}
      <datalist id="production-areas-list">
        {PRODUCTION_AREA_OPTIONS.map((area) => (
          <option key={area} value={area} />
        ))}
      </datalist>
      <datalist id="service-units-list">
        {SERVICE_UNIT_OPTIONS.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>

      {/* Modal: Novo / Editar Serviço */}
      <Modal
        open={serviceModalOpen}
        onClose={() => {
          setServiceModalOpen(false);
          setEditingService(null);
          setSrvModalNewCatOpen(false);
        }}
        title={editingService ? `Editar Serviço — ${editingService.code}` : 'Novo Serviço no Catálogo'}
        subtitle="Cadastre ou altere os preços (Cliente Final e Revendedor), unidade e tipo de catálogo."
      >
        <form onSubmit={handleSaveService} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-700">Tipo de Catálogo *</label>
                <button
                  type="button"
                  onClick={() => setSrvModalNewCatOpen((v) => !v)}
                  className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer"
                >
                  {srvModalNewCatOpen ? 'Usar existente' : '+ Novo tipo'}
                </button>
              </div>
              {!srvModalNewCatOpen ? (
                <select
                  value={srvForm.categoryId}
                  onChange={(e) => setSrvForm((p) => ({ ...p, categoryId: Number(e.target.value) }))}
                  required
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.productionArea})
                    </option>
                  ))}
                </select>
              ) : (
                <div className="space-y-2">
                  <input
                    type="text"
                    required
                    value={srvModalNewCatName}
                    onChange={(e) => setSrvModalNewCatName(e.target.value)}
                    placeholder="Nome do novo tipo de catálogo"
                    className="w-full px-3 py-2 text-sm border border-blue-300 rounded-lg"
                  />
                  <input
                    type="text"
                    list="production-areas-list"
                    required
                    value={srvModalNewCatArea}
                    onChange={(e) => setSrvModalNewCatArea(e.target.value)}
                    placeholder="Área de produção"
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Unidade *</label>
              <input
                type="text"
                list="service-units-list"
                required
                value={srvForm.unit}
                onChange={(e) => setSrvForm((p) => ({ ...p, unit: e.target.value }))}
                placeholder="Ex: m², Unidade, Metro..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nome do Serviço *</label>
            <input
              type="text"
              required
              value={srvForm.name}
              onChange={(e) => setSrvForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="Ex: Vinil Impresso por m²"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Cliente Final (MZN) *
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={srvForm.basePrice}
                onChange={(e) =>
                  setSrvForm((p) => ({ ...p, basePrice: Number(e.target.value) || 0 }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Revendedor (MZN) *
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={srvForm.resellerPrice}
                onChange={(e) =>
                  setSrvForm((p) => ({ ...p, resellerPrice: Number(e.target.value) || 0 }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Taxa Design (MZN)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={srvForm.defaultDesignFee}
                onChange={(e) =>
                  setSrvForm((p) => ({ ...p, defaultDesignFee: Number(e.target.value) || 0 }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Descrição</label>
            <textarea
              rows={2}
              value={srvForm.description}
              onChange={(e) => setSrvForm((p) => ({ ...p, description: e.target.value }))}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          {editingService && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={srvForm.active}
                onChange={(e) => setSrvForm((p) => ({ ...p, active: e.target.checked }))}
                className="rounded border-slate-300 text-blue-700"
              />
              Serviço activo para novas vendas e orçamentos
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setServiceModalOpen(false);
                setEditingService(null);
                setSrvModalNewCatOpen(false);
              }}
              className="px-4 py-2 text-xs border border-slate-200 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg cursor-pointer"
            >
              Guardar Serviço
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Novo / Editar Tipo de Catálogo */}
      <Modal
        open={categoryModalOpen}
        onClose={() => {
          setCategoryModalOpen(false);
          setEditingCategory(null);
        }}
        title={editingCategory ? `Editar Tipo de Catálogo — ${editingCategory.name}` : 'Novo Tipo de Catálogo'}
        subtitle="Organize os serviços fornecidos pela gráfica por categoria e área de produção."
      >
        <form onSubmit={handleSaveCategory} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nome do Tipo de Catálogo *
            </label>
            <input
              type="text"
              required
              value={catForm.name}
              onChange={(e) => setCatForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="Ex: Impressão Grande Formato, Brindes, Estampagem..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Área de Produção Associada *
            </label>
            <input
              type="text"
              list="production-areas-list"
              required
              value={catForm.productionArea}
              onChange={(e) => setCatForm((p) => ({ ...p, productionArea: e.target.value }))}
              placeholder="Ex: Impressão digital"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Descrição</label>
            <textarea
              rows={2}
              value={catForm.description}
              onChange={(e) => setCatForm((p) => ({ ...p, description: e.target.value }))}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setCategoryModalOpen(false);
                setEditingCategory(null);
              }}
              className="px-4 py-2 text-xs border border-slate-200 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg cursor-pointer"
            >
              Guardar Tipo de Catálogo
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Ficha Técnica */}
      <Modal
        open={recipeService !== null}
        onClose={() => setRecipeService(null)}
        title={`Ficha Técnica — ${recipeService?.name || ''}`}
        subtitle="Defina o consumo previsto de materiais do armazém por cada unidade vendida."
      >
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() =>
                setRecipeRows((p) => [
                  ...p,
                  { productId: products[0]?.id || 0, quantityPerUnit: 1, wastePercent: 5 },
                ])
              }
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Adicionar Material
            </button>
          </div>

          {recipeRows.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              Nenhum material vinculado a este serviço.
            </p>
          ) : (
            <div className="space-y-2">
              {recipeRows.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-6">
                    <select
                      value={row.productId}
                      onChange={(e) =>
                        setRecipeRows((p) =>
                          p.map((x, i) =>
                            i === idx ? { ...x, productId: Number(e.target.value) } : x
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                    >
                      <option value={0}>Seleccionar material...</option>
                      {products.map((pr) => (
                        <option key={pr.id} value={pr.id}>
                          {pr.sku} — {pr.name} ({pr.unit})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-3">
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={row.quantityPerUnit}
                      onChange={(e) =>
                        setRecipeRows((p) =>
                          p.map((x, i) =>
                            i === idx ? { ...x, quantityPerUnit: Number(e.target.value) || 0 } : x
                          )
                        )
                      }
                      placeholder="Qtd"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md tabular-nums"
                    />
                  </div>
                  <div className="col-span-2">
                    <input
                      type="number"
                      step="1"
                      min="0"
                      max="100"
                      value={row.wastePercent}
                      onChange={(e) =>
                        setRecipeRows((p) =>
                          p.map((x, i) =>
                            i === idx ? { ...x, wastePercent: Number(e.target.value) || 0 } : x
                          )
                        )
                      }
                      placeholder="% Perda"
                      className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-md tabular-nums"
                    />
                  </div>
                  <div className="col-span-1 text-right">
                    <button
                      type="button"
                      onClick={() => setRecipeRows((p) => p.filter((_, i) => i !== idx))}
                      className="p-1 text-red-600 hover:bg-red-50 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setRecipeService(null)}
              className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={saveRecipes}
              className="px-4 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg cursor-pointer"
            >
              Guardar Ficha Técnica
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
