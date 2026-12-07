import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  productCategories,
  products,
  profiles,
  stockAdjustments,
  stockLocations,
  stockMovements,
  suppliers,
} from '../../db/schema.ts';
import { type AuthRequest, requireRole } from '../../middleware/auth.ts';
import { createNotification, logAudit, round2 } from '../utils.ts';

const router = Router();

const UNITS = [
  'Unidade',
  'Metro',
  'Metro quadrado',
  'Rolo',
  'Chapa',
  'Litro',
  'Quilograma',
  'Pacote',
  'Caixa',
] as const;

router.get('/', async (_req, res) => {
  try {
    const [allProducts, categories, locations, allSuppliers, movements, staff] = await Promise.all([
      db.select().from(products).orderBy(products.name),
      db.select().from(productCategories).orderBy(productCategories.name),
      db.select().from(stockLocations).orderBy(stockLocations.name),
      db.select().from(suppliers),
      db.select().from(stockMovements).orderBy(desc(stockMovements.createdAt)).limit(150),
      db.select().from(profiles),
    ]);

    const catMap = new Map(categories.map((c) => [c.id, c.name]));
    const locMap = new Map(locations.map((l) => [l.id, l.name]));
    const supMap = new Map(allSuppliers.map((s) => [s.id, s.name]));
    const prodMap = new Map(allProducts.map((p) => [p.id, p]));
    const staffMap = new Map(staff.map((s) => [s.id, s.fullName]));

    const enrichedProducts = allProducts
      .filter((p) => !p.archived)
      .map((p) => {
        const availableStock = round2(p.currentStock - p.reservedStock);
        const stockState =
          availableStock <= 0
            ? 'ESGOTADO'
            : availableStock <= p.minStock
              ? 'BAIXO'
              : 'NORMAL';
        return {
          ...p,
          categoryName: catMap.get(p.categoryId) || '',
          locationName: p.locationId ? locMap.get(p.locationId) || '' : '',
          supplierName: p.supplierId ? supMap.get(p.supplierId) || '' : '',
          availableStock,
          stockState,
          stockValue: round2(p.currentStock * p.avgCost),
        };
      });

    const enrichedMovements = movements.map((m) => ({
      ...m,
      productName: prodMap.get(m.productId)?.name || '',
      productSku: prodMap.get(m.productId)?.sku || '',
      unit: prodMap.get(m.productId)?.unit || '',
      createdByName: m.createdBy ? staffMap.get(m.createdBy) || '' : '',
    }));

    res.json({
      products: enrichedProducts,
      categories,
      locations,
      movements: enrichedMovements,
    });
  } catch (error) {
    console.error('Erro ao carregar inventário:', error);
    res.status(500).json({ error: 'Falha ao carregar inventário.' });
  }
});

const productSchema = z.object({
  sku: z.string().min(2),
  name: z.string().min(2),
  categoryId: z.number().int().positive(),
  description: z.string().optional().default(''),
  unit: z.enum(UNITS),
  currentStock: z.number().min(0).default(0),
  minStock: z.number().min(0).default(0),
  purchasePrice: z.number().min(0).default(0),
  supplierId: z.number().int().positive().nullable().optional(),
  locationId: z.number().int().positive().nullable().optional(),
});

router.post(
  '/products',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'ARMAZEM']),
  async (req: AuthRequest, res) => {
    try {
      const parsed = productSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados do material inválidos.' });
      }
      const data = parsed.data;
      const sku = data.sku.trim().toUpperCase();

      const existing = await db.select().from(products).where(eq(products.sku, sku)).limit(1);
      if (existing.length > 0) {
        return res.status(409).json({ error: 'Já existe um artigo com este código SKU.' });
      }

      const created = await db.transaction(async (tx) => {
        const [prod] = await tx
          .insert(products)
          .values({
            sku,
            name: data.name.trim(),
            categoryId: data.categoryId,
            description: data.description,
            unit: data.unit,
            currentStock: round2(data.currentStock),
            minStock: round2(data.minStock),
            reservedStock: 0,
            purchasePrice: round2(data.purchasePrice),
            avgCost: round2(data.purchasePrice),
            supplierId: data.supplierId ?? null,
            locationId: data.locationId ?? null,
          })
          .returning();

        if (data.currentStock > 0) {
          await tx.insert(stockMovements).values({
            productId: prod.id,
            type: 'ENTRADA',
            quantity: round2(data.currentStock),
            unitCost: round2(data.purchasePrice),
            previousStock: 0,
            newStock: round2(data.currentStock),
            referenceType: 'MANUAL',
            locationToId: data.locationId ?? null,
            reason: 'Stock inicial de cadastro',
            createdBy: req.profile?.id,
          });
        }

        return prod;
      });

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'CREATE_PRODUCT',
        entityType: 'PRODUCT',
        entityId: created.id,
        details: `${created.sku} - ${created.name}`,
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('Erro ao criar material:', error);
      res.status(500).json({ error: 'Falha ao cadastrar material.' });
    }
  }
);

router.put(
  '/products/:id',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'ARMAZEM']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const parsed = productSchema.partial().safeParse(req.body);
      if (!parsed.success || Number.isNaN(id)) {
        return res.status(400).json({ error: 'Dados inválidos.' });
      }

      const [updated] = await db
        .update(products)
        .set({
          name: parsed.data.name,
          categoryId: parsed.data.categoryId,
          description: parsed.data.description,
          unit: parsed.data.unit,
          minStock: parsed.data.minStock !== undefined ? round2(parsed.data.minStock) : undefined,
          purchasePrice:
            parsed.data.purchasePrice !== undefined ? round2(parsed.data.purchasePrice) : undefined,
          supplierId: parsed.data.supplierId,
          locationId: parsed.data.locationId,
          updatedAt: new Date(),
        })
        .where(eq(products.id, id))
        .returning();

      if (!updated) return res.status(404).json({ error: 'Material não encontrado.' });
      res.json(updated);
    } catch (error) {
      console.error('Erro ao actualizar material:', error);
      res.status(500).json({ error: 'Falha ao actualizar material.' });
    }
  }
);

const movementSchema = z.object({
  productId: z.number().int().positive(),
  type: z.enum(['ENTRADA', 'SAIDA', 'AJUSTE', 'TRANSFERENCIA', 'DEVOLUCAO']),
  quantity: z.number().min(0),
  unitCost: z.number().min(0).optional(),
  locationToId: z.number().int().positive().nullable().optional(),
  reason: z.string().min(3, 'Informe o motivo do movimento'),
});

router.post(
  '/movements',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'ARMAZEM', 'PRODUCAO']),
  async (req: AuthRequest, res) => {
    try {
      const parsed = movementSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Movimento inválido.' });
      }
      const data = parsed.data;

      let lowStockAlert: { name: string; available: number; min: number; unit: string } | null = null;

      const result = await db.transaction(async (tx) => {
        const [prod] = await tx
          .select()
          .from(products)
          .where(eq(products.id, data.productId))
          .limit(1);
        if (!prod) throw new Error('NOT_FOUND');

        const qty = round2(data.quantity);
        let newStock = prod.currentStock;
        let newAvgCost = prod.avgCost;
        const unitCost = data.unitCost !== undefined ? round2(data.unitCost) : prod.avgCost;

        if (data.type === 'ENTRADA' || data.type === 'DEVOLUCAO') {
          if (qty <= 0) throw new Error('INVALID_QTY');
          newStock = round2(prod.currentStock + qty);
          if (data.type === 'ENTRADA' && unitCost > 0) {
            const totalValue = prod.currentStock * prod.avgCost + qty * unitCost;
            newAvgCost = newStock > 0 ? round2(totalValue / newStock) : unitCost;
          }
        } else if (data.type === 'SAIDA') {
          if (qty <= 0) throw new Error('INVALID_QTY');
          const available = round2(prod.currentStock - prod.reservedStock);
          if (qty > available) {
            throw new Error(`INSUFFICIENT_AVAILABLE:${available}:${prod.unit}`);
          }
          newStock = round2(prod.currentStock - qty);
        } else if (data.type === 'AJUSTE') {
          if (qty < prod.reservedStock) {
            throw new Error(`BELOW_RESERVED:${prod.reservedStock}:${prod.unit}`);
          }
          newStock = qty;
          await tx.insert(stockAdjustments).values({
            productId: prod.id,
            previousQty: prod.currentStock,
            adjustedQty: newStock,
            difference: round2(newStock - prod.currentStock),
            reason: data.reason,
            createdBy: req.profile?.id,
          });
        } else if (data.type === 'TRANSFERENCIA') {
          // Atualiza a localização mantendo o saldo global íntegro
          await tx
            .update(products)
            .set({ locationId: data.locationToId ?? prod.locationId, updatedAt: new Date() })
            .where(eq(products.id, prod.id));
        }

        const [updatedProd] = await tx
          .update(products)
          .set({
            currentStock: newStock,
            avgCost: newAvgCost,
            purchasePrice: data.type === 'ENTRADA' && unitCost > 0 ? unitCost : prod.purchasePrice,
            updatedAt: new Date(),
          })
          .where(eq(products.id, prod.id))
          .returning();

        const [movement] = await tx
          .insert(stockMovements)
          .values({
            productId: prod.id,
            type: data.type,
            quantity: data.type === 'AJUSTE' ? Math.abs(round2(newStock - prod.currentStock)) : qty,
            unitCost,
            previousStock: prod.currentStock,
            newStock,
            referenceType: data.type === 'AJUSTE' ? 'ADJUSTMENT' : 'MANUAL',
            locationFromId: prod.locationId,
            locationToId: data.locationToId ?? prod.locationId,
            reason: data.reason,
            createdBy: req.profile?.id,
          })
          .returning();

        const availableAfter = round2(newStock - prod.reservedStock);
        if (availableAfter <= prod.minStock) {
          lowStockAlert = {
            name: prod.name,
            available: availableAfter,
            min: prod.minStock,
            unit: prod.unit,
          };
        }

        return { updatedProd, movement };
      });

      if (lowStockAlert) {
        const alert = lowStockAlert as { name: string; available: number; min: number; unit: string };
        await createNotification({
          targetRole: 'ARMAZEM',
          title: alert.available <= 0 ? 'Material Esgotado' : 'Alerta de Stock Baixo',
          message: `${alert.name}: disponível ${alert.available} ${alert.unit} (mínimo ${alert.min} ${alert.unit}).`,
          type: alert.available <= 0 ? 'ALERT' : 'WARNING',
          entityType: 'PRODUCT',
          entityId: result.updatedProd.id,
        });
      }

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: `STOCK_${data.type}`,
        entityType: 'PRODUCT',
        entityId: result.updatedProd.id,
        details: `${result.updatedProd.sku}: ${data.type} (${data.reason})`,
      });

      res.status(201).json(result);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '';
      if (msg === 'NOT_FOUND') return res.status(404).json({ error: 'Material não encontrado.' });
      if (msg === 'INVALID_QTY') return res.status(400).json({ error: 'Quantidade deve ser maior que zero.' });
      if (msg.startsWith('INSUFFICIENT_AVAILABLE:')) {
        const [, avail, unit] = msg.split(':');
        return res.status(409).json({
          error: `Stock disponível insuficiente (disponível sem reservas: ${avail} ${unit}).`,
        });
      }
      if (msg.startsWith('BELOW_RESERVED:')) {
        const [, resQty, unit] = msg.split(':');
        return res.status(409).json({
          error: `Não é possível ajustar abaixo da quantidade reservada para produção (${resQty} ${unit}).`,
        });
      }
      console.error('Erro ao registar movimento de stock:', error);
      res.status(500).json({ error: 'Falha ao registar movimento de stock.' });
    }
  }
);

export default router;
