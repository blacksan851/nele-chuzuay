import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  customers,
  orderItems,
  orderStatusHistory,
  orders,
  productionMaterials,
  productionOrders,
  productionTasks,
  products,
  profiles,
  serviceRecipes,
  stockMovements,
  stockReservations,
} from '../../db/schema.ts';
import { type AuthRequest, requireRole } from '../../middleware/auth.ts';
import {
  PRODUCTION_AREAS,
  createNotification,
  logAudit,
  nextSequentialCode,
  round2,
} from '../utils.ts';

const router = Router();

router.get('/', async (_req, res) => {
  try {
    const [allPOs, allMats, allTasks, allOrders, allCustomers, allProducts, allStaff] =
      await Promise.all([
        db.select().from(productionOrders).orderBy(desc(productionOrders.id)),
        db.select().from(productionMaterials),
        db.select().from(productionTasks),
        db.select().from(orders),
        db.select().from(customers),
        db.select().from(products),
        db.select().from(profiles),
      ]);

    const orderMap = new Map(allOrders.map((o) => [o.id, o]));
    const custMap = new Map(allCustomers.map((c) => [c.id, c]));
    const prodMap = new Map(allProducts.map((p) => [p.id, p]));
    const staffMap = new Map(allStaff.map((s) => [s.id, s]));

    const enriched = allPOs.map((po) => {
      const ord = orderMap.get(po.orderId) || null;
      const cust = ord ? custMap.get(ord.customerId) || null : null;
      const materials = allMats
        .filter((m) => m.productionOrderId === po.id)
        .map((m) => {
          const p = prodMap.get(m.productId);
          return {
            ...m,
            productName: p?.name || '',
            productSku: p?.sku || '',
            unit: p?.unit || '',
            availableStock: p ? round2(p.currentStock - p.reservedStock) : 0,
          };
        });
      const tasks = allTasks.filter((t) => t.productionOrderId === po.id);
      const revenue = ord?.totalAmount || 0;
      const totalOrderCost = ord?.productionCost || po.actualCost || po.plannedCost;
      const estimatedProfit = round2(revenue - totalOrderCost);
      const marginPct = revenue > 0 ? round2((estimatedProfit / revenue) * 100) : 0;

      return {
        ...po,
        order: ord,
        customer: cust,
        assignedToName: po.assignedTo ? staffMap.get(po.assignedTo)?.fullName || '' : '',
        materials,
        tasks,
        profitability: {
          revenue,
          cost: totalOrderCost,
          estimatedProfit,
          marginPct,
        },
      };
    });

    res.json(enriched);
  } catch (error) {
    console.error('Erro ao listar ordens de produção:', error);
    res.status(500).json({ error: 'Falha ao carregar ordens de produção.' });
  }
});

const createPOSchema = z.object({
  orderId: z.number().int().positive(),
  area: z.enum(PRODUCTION_AREAS),
  assignedTo: z.number().int().positive().nullable().optional(),
  notes: z.string().optional().default(''),
  materials: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        plannedQty: z.number().positive(),
      })
    )
    .optional(),
  tasks: z.array(z.string().min(2)).optional(),
});

router.post(
  '/',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'PRODUCAO', 'COMERCIAL', 'DESIGNER']),
  async (req: AuthRequest, res) => {
    try {
      const parsed = createPOSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados da ordem de produção inválidos.' });
      }
      const data = parsed.data;

      const [order] = await db.select().from(orders).where(eq(orders.id, data.orderId)).limit(1);
      if (!order) return res.status(404).json({ error: 'Encomenda não encontrada.' });
      if (order.status === 'Cancelado') {
        return res.status(400).json({ error: 'Não é possível produzir uma encomenda cancelada.' });
      }

      // If materials were not manually specified, derive from order items' service recipes!
      let plannedMaterials = data.materials || [];
      if (plannedMaterials.length === 0) {
        const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
        const derivedMap = new Map<number, number>();
        for (const item of items) {
          if (item.serviceId) {
            const recipes = await db
              .select()
              .from(serviceRecipes)
              .where(eq(serviceRecipes.serviceId, item.serviceId));
            for (const r of recipes) {
              const qty = round2(r.quantityPerUnit * item.quantity * (1 + r.wastePercent / 100));
              derivedMap.set(r.productId, round2((derivedMap.get(r.productId) || 0) + qty));
            }
          }
        }
        plannedMaterials = Array.from(derivedMap.entries()).map(([productId, plannedQty]) => ({
          productId,
          plannedQty,
        }));
      }

      const code = await nextSequentialCode('production_orders', 'OP', true);

      const created = await db.transaction(async (tx) => {
        let plannedCost = 0;
        const matRows: Array<{
          productId: number;
          plannedQty: number;
          unitCost: number;
        }> = [];

        for (const m of plannedMaterials) {
          const [prod] = await tx
            .select()
            .from(products)
            .where(eq(products.id, m.productId))
            .limit(1);
          if (prod) {
            const unitCost = prod.avgCost || prod.purchasePrice || 0;
            plannedCost = round2(plannedCost + m.plannedQty * unitCost);
            matRows.push({
              productId: m.productId,
              plannedQty: round2(m.plannedQty),
              unitCost,
            });
          }
        }

        const [po] = await tx
          .insert(productionOrders)
          .values({
            code,
            orderId: data.orderId,
            area: data.area,
            status: 'PENDENTE',
            assignedTo: data.assignedTo ?? null,
            plannedCost,
            actualCost: 0,
            notes: data.notes,
            createdBy: req.profile?.id,
          })
          .returning();

        if (matRows.length > 0) {
          await tx.insert(productionMaterials).values(
            matRows.map((m) => ({
              productionOrderId: po.id,
              productId: m.productId,
              plannedQty: m.plannedQty,
              reservedQty: 0,
              consumedQty: 0,
              unitCost: m.unitCost,
              status: 'PREVISTO',
            }))
          );
        }

        const taskList =
          data.tasks && data.tasks.length > 0
            ? data.tasks
            : [`Preparação (${data.area})`, `Execução (${data.area})`, 'Conferência e Acabamento'];

        await tx.insert(productionTasks).values(
          taskList.map((title) => ({
            productionOrderId: po.id,
            title,
            area: data.area,
            assignedTo: data.assignedTo ?? null,
            status: 'PENDENTE',
          }))
        );

        return po;
      });

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'CREATE_PRODUCTION_ORDER',
        entityType: 'PRODUCTION_ORDER',
        entityId: created.id,
        details: `${created.code} para encomenda ${order.code} (${data.area})`,
      });

      await createNotification({
        targetRole: 'PRODUCAO',
        title: 'Nova Ordem de Produção',
        message: `Ordem ${created.code} (${data.area}) criada para a encomenda ${order.code}.`,
        type: 'INFO',
        entityType: 'PRODUCTION_ORDER',
        entityId: created.id,
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('Erro ao criar ordem de produção:', error);
      res.status(500).json({ error: 'Falha ao criar ordem de produção.' });
    }
  }
);

// Verificar disponibilidade e RESERVAR materiais atomicamente
router.post(
  '/:id/reserve',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'PRODUCAO', 'ARMAZEM']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (Number.isNaN(id)) return res.status(400).json({ error: 'ID inválido.' });

      const result = await db.transaction(async (tx) => {
        const [po] = await tx
          .select()
          .from(productionOrders)
          .where(eq(productionOrders.id, id))
          .limit(1);
        if (!po) throw new Error('NOT_FOUND');
        if (po.status !== 'PENDENTE') {
          throw new Error('INVALID_STATE_RESERVE');
        }

        const [order] = await tx
          .select()
          .from(orders)
          .where(eq(orders.id, po.orderId))
          .limit(1);
        if (!order || order.status === 'Cancelado') {
          throw new Error('ORDER_CANCELLED');
        }

        const materials = await tx
          .select()
          .from(productionMaterials)
          .where(
            and(
              eq(productionMaterials.productionOrderId, id),
              eq(productionMaterials.status, 'PREVISTO')
            )
          );

        let plannedCost = 0;
        for (const mat of materials) {
          const [prod] = await tx
            .select()
            .from(products)
            .where(eq(products.id, mat.productId))
            .limit(1);
          if (!prod) throw new Error(`PRODUCT_MISSING:${mat.productId}`);

          const available = round2(prod.currentStock - prod.reservedStock);
          if (available < mat.plannedQty) {
            throw new Error(
              `INSUFFICIENT_STOCK:${prod.name}:${available}:${mat.plannedQty}:${prod.unit}`
            );
          }

          const newReserved = round2(prod.reservedStock + mat.plannedQty);
          await tx
            .update(products)
            .set({ reservedStock: newReserved, updatedAt: new Date() })
            .where(eq(products.id, prod.id));

          const unitCost = prod.avgCost || prod.purchasePrice || 0;
          plannedCost = round2(plannedCost + mat.plannedQty * unitCost);

          await tx.insert(stockReservations).values({
            orderId: po.orderId,
            productionOrderId: po.id,
            productId: prod.id,
            reservedQty: mat.plannedQty,
            consumedQty: 0,
            status: 'ATIVA',
            createdBy: req.profile?.id,
          });

          await tx
            .update(productionMaterials)
            .set({
              reservedQty: mat.plannedQty,
              unitCost,
              status: 'RESERVADO',
            })
            .where(eq(productionMaterials.id, mat.id));

          await tx.insert(stockMovements).values({
            productId: prod.id,
            type: 'RESERVA',
            quantity: mat.plannedQty,
            unitCost,
            previousStock: prod.currentStock,
            newStock: prod.currentStock,
            referenceType: 'PRODUCTION',
            referenceId: po.id,
            reason: `Reserva para ${po.code} (${order.code})`,
            createdBy: req.profile?.id,
          });
        }

        const [updatedPO] = await tx
          .update(productionOrders)
          .set({
            status: 'RESERVADO',
            plannedCost,
            startedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(productionOrders.id, id))
          .returning();

        if (
          order.status !== 'Em produção' &&
          order.status !== 'Acabamento' &&
          order.status !== 'Controlo de qualidade' &&
          order.status !== 'Pronto para entrega' &&
          order.status !== 'Entregue'
        ) {
          await tx
            .update(orders)
            .set({ status: 'Em produção', updatedAt: new Date() })
            .where(eq(orders.id, order.id));
          await tx.insert(orderStatusHistory).values({
            orderId: order.id,
            previousStatus: order.status,
            newStatus: 'Em produção',
            notes: `Materiais reservados via ${po.code}`,
            changedBy: req.profile?.id,
          });
        }

        return { updatedPO, count: materials.length };
      });

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'RESERVE_PRODUCTION_MATERIALS',
        entityType: 'PRODUCTION_ORDER',
        entityId: id,
        details: `${result.updatedPO.code}: ${result.count} materiais reservados`,
      });

      res.json(result.updatedPO);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '';
      if (msg === 'NOT_FOUND')
        return res.status(404).json({ error: 'Ordem de produção não encontrada.' });
      if (msg === 'INVALID_STATE_RESERVE')
        return res
          .status(400)
          .json({ error: 'Os materiais desta ordem já foram reservados ou processados.' });
      if (msg === 'ORDER_CANCELLED')
        return res.status(400).json({ error: 'A encomenda associada está cancelada.' });
      if (msg.startsWith('INSUFFICIENT_STOCK:')) {
        const [, name, avail, reqQty, unit] = msg.split(':');
        return res.status(409).json({
          error: `Stock insuficiente para "${name}". Disponível: ${avail} ${unit}, Necessário: ${reqQty} ${unit}.`,
        });
      }
      console.error('Erro ao reservar materiais:', error);
      res.status(500).json({ error: 'Falha ao reservar materiais para produção.' });
    }
  }
);

const consumeSchema = z.object({
  materials: z.array(
    z.object({
      materialId: z.number().int().positive(),
      actualQty: z.number().min(0),
    })
  ),
  completeNow: z.boolean().optional().default(false),
});

// Registar consumo efectivo de materiais (sem dupla dedução)
router.post(
  '/:id/consume',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'PRODUCAO', 'ARMAZEM']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const parsed = consumeSchema.safeParse(req.body);
      if (!parsed.success || Number.isNaN(id)) {
        return res.status(400).json({ error: 'Dados de consumo inválidos.' });
      }

      const lowStockAlerts: Array<{ name: string; remaining: number; min: number; unit: string }> =
        [];

      const result = await db.transaction(async (tx) => {
        const [po] = await tx
          .select()
          .from(productionOrders)
          .where(eq(productionOrders.id, id))
          .limit(1);
        if (!po) throw new Error('NOT_FOUND');
        if (po.status === 'PENDENTE') {
          throw new Error('RESERVE_FIRST');
        }
        if (po.status === 'CONCLUIDA' || po.status === 'CANCELADA') {
          throw new Error('ALREADY_FINALIZED');
        }

        const qtyMap = new Map(
          parsed.data.materials.map((m) => [m.materialId, round2(m.actualQty)])
        );

        const reservedMats = await tx
          .select()
          .from(productionMaterials)
          .where(
            and(
              eq(productionMaterials.productionOrderId, id),
              eq(productionMaterials.status, 'RESERVADO')
            )
          );

        if (reservedMats.length === 0 && parsed.data.materials.length > 0) {
          throw new Error('NOTHING_TO_CONSUME');
        }

        let sessionCost = 0;

        for (const mat of reservedMats) {
          const actualQty = qtyMap.has(mat.id) ? qtyMap.get(mat.id)! : mat.reservedQty;
          const [prod] = await tx
            .select()
            .from(products)
            .where(eq(products.id, mat.productId))
            .limit(1);
          if (!prod) throw new Error('PRODUCT_NOT_FOUND');

          const extraNeeded = round2(Math.max(0, actualQty - mat.reservedQty));
          const freeAvailable = round2(prod.currentStock - prod.reservedStock);
          if (extraNeeded > freeAvailable) {
            throw new Error(
              `INSUFFICIENT_EXTRA:${prod.name}:${freeAvailable}:${extraNeeded}:${prod.unit}`
            );
          }

          const newCurrent = round2(prod.currentStock - actualQty);
          const newReserved = round2(Math.max(0, prod.reservedStock - mat.reservedQty));
          if (newCurrent < 0) {
            throw new Error(`NEGATIVE_STOCK:${prod.name}`);
          }

          await tx
            .update(products)
            .set({
              currentStock: newCurrent,
              reservedStock: newReserved,
              updatedAt: new Date(),
            })
            .where(eq(products.id, prod.id));

          if (newCurrent - newReserved <= prod.minStock) {
            lowStockAlerts.push({
              name: prod.name,
              remaining: round2(newCurrent - newReserved),
              min: prod.minStock,
              unit: prod.unit,
            });
          }

          const unitCost = prod.avgCost || mat.unitCost || prod.purchasePrice || 0;
          sessionCost = round2(sessionCost + actualQty * unitCost);

          await tx
            .update(productionMaterials)
            .set({
              consumedQty: actualQty,
              unitCost,
              status: 'CONSUMIDO',
            })
            .where(eq(productionMaterials.id, mat.id));

          await tx
            .update(stockReservations)
            .set({
              consumedQty: actualQty,
              status: 'CONSUMIDA',
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(stockReservations.productionOrderId, id),
                eq(stockReservations.productId, prod.id),
                eq(stockReservations.status, 'ATIVA')
              )
            );

          await tx.insert(stockMovements).values({
            productId: prod.id,
            type: 'CONSUMO',
            quantity: actualQty,
            unitCost,
            previousStock: prod.currentStock,
            newStock: newCurrent,
            referenceType: 'PRODUCTION',
            referenceId: po.id,
            reason: `Consumo confirmado na ${po.code}`,
            createdBy: req.profile?.id,
          });
        }

        const totalActualCost = round2(po.actualCost + sessionCost);
        const nextStatus = parsed.data.completeNow ? 'CONCLUIDA' : 'EM_EXECUCAO';

        const [updatedPO] = await tx
          .update(productionOrders)
          .set({
            actualCost: totalActualCost,
            status: nextStatus,
            completedAt: parsed.data.completeNow ? new Date() : po.completedAt,
            updatedAt: new Date(),
          })
          .where(eq(productionOrders.id, id))
          .returning();

        // Recalcular custo de produção total na encomenda
        const siblingPOs = await tx
          .select()
          .from(productionOrders)
          .where(eq(productionOrders.orderId, po.orderId));
        const orderCost = round2(
          siblingPOs
            .filter((s) => s.status !== 'CANCELADA')
            .reduce((sum, s) => sum + (s.id === id ? totalActualCost : s.actualCost), 0)
        );

        await tx
          .update(orders)
          .set({ productionCost: orderCost, updatedAt: new Date() })
          .where(eq(orders.id, po.orderId));

        return updatedPO;
      });

      for (const alert of lowStockAlerts) {
        await createNotification({
          targetRole: 'ARMAZEM',
          title: alert.remaining <= 0 ? 'Material Esgotado' : 'Stock Mínimo Atingido',
          message: `${alert.name}: disponível ${alert.remaining} ${alert.unit} (mínimo ${alert.min} ${alert.unit}).`,
          type: alert.remaining <= 0 ? 'ALERT' : 'WARNING',
          entityType: 'PRODUCT',
        });
      }

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'CONSUME_PRODUCTION_MATERIALS',
        entityType: 'PRODUCTION_ORDER',
        entityId: id,
        details: `${result.code}: consumo confirmado (custo acumulado ${result.actualCost} MZN)`,
      });

      res.json(result);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '';
      if (msg === 'NOT_FOUND')
        return res.status(404).json({ error: 'Ordem de produção não encontrada.' });
      if (msg === 'RESERVE_FIRST')
        return res.status(400).json({
          error: 'É obrigatório verificar disponibilidade e reservar os materiais antes de consumir.',
        });
      if (msg === 'ALREADY_FINALIZED')
        return res.status(400).json({ error: 'Esta ordem de produção já foi concluída ou cancelada.' });
      if (msg === 'NOTHING_TO_CONSUME')
        return res.status(400).json({ error: 'Todos os materiais reservados já foram consumidos.' });
      if (msg.startsWith('INSUFFICIENT_EXTRA:')) {
        const [, name, free, needed, unit] = msg.split(':');
        return res.status(409).json({
          error: `Consumo excede reserva e stock disponível de "${name}" (livre: ${free} ${unit}, adicional: ${needed} ${unit}).`,
        });
      }
      console.error('Erro ao registar consumo:', error);
      res.status(500).json({ error: 'Falha ao registar consumo de materiais.' });
    }
  }
);

router.patch(
  '/:id/complete',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'PRODUCAO']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const [po] = await db
        .select()
        .from(productionOrders)
        .where(eq(productionOrders.id, id))
        .limit(1);
      if (!po) return res.status(404).json({ error: 'Ordem não encontrada.' });

      const unconsumed = await db
        .select()
        .from(productionMaterials)
        .where(
          and(
            eq(productionMaterials.productionOrderId, id),
            eq(productionMaterials.status, 'RESERVADO')
          )
        );
      if (unconsumed.length > 0) {
        return res.status(400).json({
          error: 'Confirme o consumo real dos materiais reservados antes de concluir a ordem.',
        });
      }

      const [updated] = await db
        .update(productionOrders)
        .set({ status: 'CONCLUIDA', completedAt: new Date(), updatedAt: new Date() })
        .where(eq(productionOrders.id, id))
        .returning();

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'COMPLETE_PRODUCTION_ORDER',
        entityType: 'PRODUCTION_ORDER',
        entityId: id,
        details: `${po.code} concluída`,
      });

      res.json(updated);
    } catch (error) {
      console.error('Erro ao concluir ordem de produção:', error);
      res.status(500).json({ error: 'Falha ao concluir ordem de produção.' });
    }
  }
);

router.patch(
  '/tasks/:taskId',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'PRODUCAO', 'DESIGNER']),
  async (req: AuthRequest, res) => {
    try {
      const taskId = Number(req.params.taskId);
      const status = String(req.body?.status || '');
      if (!['PENDENTE', 'EM_CURSO', 'CONCLUIDA'].includes(status)) {
        return res.status(400).json({ error: 'Estado de tarefa inválido.' });
      }
      const [updated] = await db
        .update(productionTasks)
        .set({
          status,
          completedAt: status === 'CONCLUIDA' ? new Date() : null,
        })
        .where(eq(productionTasks.id, taskId))
        .returning();
      res.json(updated || null);
    } catch (error) {
      console.error('Erro ao actualizar tarefa:', error);
      res.status(500).json({ error: 'Falha ao actualizar tarefa.' });
    }
  }
);

export default router;
