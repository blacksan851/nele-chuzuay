import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, FileText, Settings2, ShoppingBag } from 'lucide-react';
import { formatMZN, formatNumber } from '../lib/format';

export type CalculatorPricingTier = 'CLIENTE_FINAL' | 'REVENDEDOR';

export interface CalculatorCategoryOption {
  id: number;
  name: string;
}

export interface CalculatorServiceOption {
  id: number;
  code: string;
  categoryId?: number;
  categoryName?: string;
  name: string;
  unit: string;
  basePrice: number;
  resellerPrice: number;
  defaultDesignFee: number;
  active?: boolean;
}

export interface CalculatorTransferPayload {
  serviceId: number | null;
  description: string;
  dimensions: string;
  quantity: number;
  unitPrice: number;
  pricingTier: CalculatorPricingTier;
  includeDesign: boolean;
  designFee: number;
  widthInput: string;
  heightInput: string;
  measureUnit: 'm' | 'cm';
  pieces: number;
}

interface QuotationCalculatorProps {
  categories?: CalculatorCategoryOption[];
  services: CalculatorServiceOption[];
  defaultDesignFee?: number;
  canWrite: boolean;
  onCreateDocument: (mode: 'QUOTATION' | 'DIRECT_SALE', payload: CalculatorTransferPayload) => void;
  onManageCatalog?: () => void;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export const QuotationCalculator: React.FC<QuotationCalculatorProps> = ({
  categories = [],
  services,
  defaultDesignFee = 500,
  canWrite,
  onCreateDocument,
  onManageCatalog,
}) => {
  const [selectedCategoryId, setSelectedCategoryId] = useState<number>(0);
  const [selectedServiceId, setSelectedServiceId] = useState<number>(0);
  const [pricingTier, setPricingTier] = useState<CalculatorPricingTier>('CLIENTE_FINAL');
  const [customUnitPrice, setCustomUnitPrice] = useState<number>(450);
  const [widthInput, setWidthInput] = useState<string>('2');
  const [heightInput, setHeightInput] = useState<string>('1.5');
  const [measureUnit, setMeasureUnit] = useState<'m' | 'cm'>('m');
  const [pieces, setPieces] = useState<number>(1);
  const [includeDesign, setIncludeDesign] = useState<boolean>(false);
  const [designFee, setDesignFee] = useState<number>(defaultDesignFee);

  const activeServices = useMemo(
    () => services.filter((s) => s.active !== false),
    [services]
  );

  const filteredServices = useMemo(() => {
    if (selectedCategoryId === 0) return activeServices;
    return activeServices.filter((s) => s.categoryId === selectedCategoryId);
  }, [activeServices, selectedCategoryId]);

  const groupedServices = useMemo(() => {
    const groups = new Map<string, CalculatorServiceOption[]>();
    for (const s of filteredServices) {
      const label = s.categoryName || 'Outros Serviços';
      const list = groups.get(label) || [];
      list.push(s);
      groups.set(label, list);
    }
    return Array.from(groups.entries());
  }, [filteredServices]);

  // Seleccionar automaticamente o primeiro serviço medido em metros quando o catálogo carrega
  useEffect(() => {
    if (activeServices.length > 0 && selectedServiceId === 0) {
      const meterService =
        activeServices.find((s) => /vinil/i.test(s.name)) ||
        activeServices.find((s) => /(m²|m2|metro)/i.test(s.unit)) ||
        activeServices[0];
      if (meterService) {
        setSelectedServiceId(meterService.id);
        setDesignFee(meterService.defaultDesignFee || defaultDesignFee);
      }
    }
  }, [activeServices, selectedServiceId, defaultDesignFee]);

  const activeService = activeServices.find((s) => s.id === selectedServiceId) || null;

  const resolvedUnitPrice = (() => {
    if (!activeService) return Math.max(0, customUnitPrice);
    if (pricingTier === 'REVENDEDOR') {
      const rPrice = Number(activeService.resellerPrice ?? 0);
      return rPrice > 0 ? rPrice : Number(activeService.basePrice ?? 0);
    }
    return Number(activeService.basePrice ?? 0);
  })();

  const rawW = parseFloat(widthInput.replace(',', '.'));
  const rawH = parseFloat(heightInput.replace(',', '.'));
  const validW = Number.isFinite(rawW) && rawW > 0 ? rawW : 0;
  const validH = Number.isFinite(rawH) && rawH > 0 ? rawH : 0;

  const widthMeters = measureUnit === 'cm' ? validW / 100 : validW;
  const heightMeters = measureUnit === 'cm' ? validH / 100 : validH;
  const safePieces = Math.max(1, Math.floor(pieces || 1));

  const areaPerPiece = round2(widthMeters * heightMeters);
  const totalArea = round2(areaPerPiece * safePieces);
  const subtotal = round2(totalArea * resolvedUnitPrice);
  const appliedDesign = includeDesign ? round2(Math.max(0, designFee)) : 0;
  const totalAmount = round2(subtotal + appliedDesign);

  const handleSelectCategory = (catId: number) => {
    setSelectedCategoryId(catId);
    const matching =
      catId === 0
        ? activeServices
        : activeServices.filter((s) => s.categoryId === catId);
    if (matching.length > 0 && !matching.some((s) => s.id === selectedServiceId)) {
      const first = matching[0];
      setSelectedServiceId(first.id);
      if (first.defaultDesignFee > 0) {
        setDesignFee(first.defaultDesignFee);
      }
    }
  };

  const handleSelectService = (idValue: number) => {
    setSelectedServiceId(idValue);
    const srv = activeServices.find((s) => s.id === idValue);
    if (srv && srv.defaultDesignFee > 0) {
      setDesignFee(srv.defaultDesignFee);
    }
  };

  const handleTransfer = (mode: 'QUOTATION' | 'DIRECT_SALE') => {
    const dimLabel =
      safePieces > 1
        ? `${widthInput || '0'}×${heightInput || '0'}${measureUnit} (${safePieces} un)`
        : `${widthInput || '0'}×${heightInput || '0'}${measureUnit}`;

    onCreateDocument(mode, {
      serviceId: activeService ? activeService.id : null,
      description: activeService ? activeService.name : 'Impressão por m²',
      dimensions: dimLabel,
      quantity: Math.max(0.01, totalArea),
      unitPrice: resolvedUnitPrice,
      pricingTier,
      includeDesign,
      designFee: appliedDesign,
      widthInput,
      heightInput,
      measureUnit,
      pieces: safePieces,
    });
  };

  return (
    <section
      aria-label="Calculadora de Orçamentos por Metro Quadrado"
      className="bg-white border border-slate-200 rounded-xl p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-2.5">
          <Calculator className="w-4 h-4 text-blue-700 shrink-0" />
          <div>
            <h3 className="font-display font-semibold text-sm text-slate-900">
              Calculadora de Orçamentos (m²)
            </h3>
            <p className="text-xs text-slate-500">
              Seleccione o tipo de catálogo, serviço, tabela de cliente e dimensões para calcular o valor automaticamente.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canWrite && onManageCatalog && (
            <button
              type="button"
              onClick={onManageCatalog}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 text-slate-700 hover:border-blue-300 hover:text-blue-700 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Settings2 className="w-3.5 h-3.5" />
              Personalizar Catálogos
            </button>
          )}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setPricingTier('CLIENTE_FINAL')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                pricingTier === 'CLIENTE_FINAL'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Cliente Final
            </button>
            <button
              type="button"
              onClick={() => setPricingTier('REVENDEDOR')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                pricingTier === 'REVENDEDOR'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Revendedor
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-4 items-start">
        {/* Inputs */}
        <div className="lg:col-span-8 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            {categories.length > 0 && (
              <div className="sm:col-span-4">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tipo de Catálogo
                </label>
                <select
                  value={selectedCategoryId}
                  onChange={(e) => handleSelectCategory(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value={0}>Todos os tipos</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div
              className={
                categories.length > 0
                  ? selectedServiceId === 0
                    ? 'sm:col-span-5'
                    : 'sm:col-span-8'
                  : selectedServiceId === 0
                    ? 'sm:col-span-8'
                    : 'sm:col-span-12'
              }
            >
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Produto / Serviço do Catálogo
              </label>
              <select
                value={selectedServiceId}
                onChange={(e) => handleSelectService(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {groupedServices.map(([groupLabel, groupItems]) => (
                  <optgroup key={groupLabel} label={groupLabel}>
                    {groupItems.map((s) => {
                      const tierRate =
                        pricingTier === 'REVENDEDOR' && s.resellerPrice > 0
                          ? s.resellerPrice
                          : s.basePrice;
                      return (
                        <option key={s.id} value={s.id}>
                          {s.name} — {formatMZN(tierRate)}/{s.unit}
                        </option>
                      );
                    })}
                  </optgroup>
                ))}
                <option value={0}>Outro produto (preço manual por m²)</option>
              </select>
            </div>

            {selectedServiceId === 0 && (
              <div className={categories.length > 0 ? 'sm:col-span-3' : 'sm:col-span-4'}>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Preço Manual / m² (MZN)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={customUnitPrice}
                  onChange={(e) => setCustomUnitPrice(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Largura</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={widthInput}
                onChange={(e) => setWidthInput(e.target.value)}
                placeholder="Ex: 2,5"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Altura</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={heightInput}
                onChange={(e) => setHeightInput(e.target.value)}
                placeholder="Ex: 1,5"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Unidade</label>
              <select
                value={measureUnit}
                onChange={(e) => setMeasureUnit(e.target.value as 'm' | 'cm')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="m">Metros (m)</option>
                <option value="cm">Centímetros (cm)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Quantidade</label>
              <input
                type="number"
                min="1"
                step="1"
                value={pieces}
                onChange={(e) => setPieces(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <label className="inline-flex items-center gap-2.5 cursor-pointer text-xs font-medium text-slate-800">
              <input
                type="checkbox"
                checked={includeDesign}
                onChange={(e) => setIncludeDesign(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              <span>Incluir Taxa de Design (+{formatMZN(defaultDesignFee)} padrão)</span>
            </label>

            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-500 whitespace-nowrap">Design (MZN):</label>
              <input
                type="number"
                min="0"
                step="1"
                disabled={!includeDesign}
                value={designFee}
                onChange={(e) => setDesignFee(Number(e.target.value) || 0)}
                className="w-28 px-2.5 py-1.5 text-sm border border-slate-200 rounded-lg tabular-nums disabled:opacity-50"
              />
            </div>
          </div>
        </div>

        {/* Live Calculation Summary */}
        <div className="lg:col-span-4 lg:border-l lg:border-slate-200 lg:pl-6 space-y-3">
          <div className="space-y-2 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>Tabela activa</span>
              <span className="font-semibold text-blue-700">
                {pricingTier === 'REVENDEDOR' ? 'Revendedor' : 'Cliente Final'}
              </span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Área por peça</span>
              <span className="font-mono-num text-slate-900">{formatNumber(areaPerPiece)} m²</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Área total ({safePieces} {safePieces === 1 ? 'peça' : 'peças'})</span>
              <span className="font-mono-num font-semibold text-slate-900">
                {formatNumber(totalArea)} m²
              </span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Preço / m²</span>
              <span className="font-mono-num text-slate-900">{formatMZN(resolvedUnitPrice)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Impressão / Produção</span>
              <span className="font-mono-num text-slate-900">{formatMZN(subtotal)}</span>
            </div>
            {includeDesign && (
              <div className="flex justify-between text-slate-600">
                <span>Taxa de Design</span>
                <span className="font-mono-num text-slate-900">{formatMZN(appliedDesign)}</span>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-200 flex items-baseline justify-between">
            <span className="text-xs font-semibold text-slate-700">Total Calculado</span>
            <span className="font-mono-num font-bold text-xl text-blue-700">
              {formatMZN(totalAmount)}
            </span>
          </div>

          {canWrite && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={totalArea <= 0}
                onClick={() => handleTransfer('QUOTATION')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-lg disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                Criar Orçamento
              </button>
              <button
                type="button"
                disabled={totalArea <= 0}
                onClick={() => handleTransfer('DIRECT_SALE')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-blue-700 text-blue-700 hover:bg-blue-50 rounded-lg disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                Venda Directa
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
