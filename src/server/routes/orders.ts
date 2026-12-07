import { Router } from 'express';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  cashMovements,
  cashRegisters,
  customers,
  files,
  orderItems,
  orderStatusHistory,
  orders,
  payments,
  productionMaterials,
  productionOrders,
  products,
  profiles,
  stockMovements,
  stockReservations,
} from '../../db/schema.ts';
import { type AuthRequest, requireRole } from '../../middleware/auth.ts';
import {
  ORDER_STATUSES,
  createNotification,
  logAudit,
  nextSequentialCode,
  round2,
  todayMaputo,
} from '../utils.ts';

const router = Router();

const orderItemSchema = z.object({
  serviceId: z.number().int().positive().nullable().optional(),
  description: z.string().min(2),
  dimensions: z.string().optional().default(''),
  quantity: z.number().positive(),
  unitPrice: z.number().min(0),
  discount: z.number().min(0).default(0),
});

const createOrderSchema = z.object({
  customerId: z.number().int().positive(),
  isDirectSale: z.boolean().optional().default(false),
  title: z.string().min(2).optional(),
  description: z.string().optional().default(''),
  entryDate: z.string().optional(),
  deliveryDeadline: z.string().optional().default(''),
  responsibleId: z.number().int().positive().nullable().optional(),
  pricingTier: z.enum(['CLIENTE_FINAL', 'REVENDEDOR']).default('CLIENTE_FINAL'),
  includeDesign: z.boolean().default(false),
  designFee: z.number().min(0).default(500),
  discountAmount: z.number().min(0).default(0),
  paymentTerms: z.string().optional().default(''),
  initialPayment: z
    .object({
      amount: z.number().positive(),
      method: z.string().min(2),
      reference: z.string().optional().default(''),
    })
    .optional(),
  items: z.array(orderItemSchema).min(1),
});

router.get('/', async (req: AuthRequest, res) => {
  try {
    const statusFilter = String(req.query.status || '');
    const search = String(req.query.q || '').trim().toLowerCase();

    const [allOrders, allItems, allCustomers, allStaff] = await Promise.all([
      db.select().from(orders).orderBy(desc(orders.id)),
      db.select().from(orderItems),
      db.select().from(customers),
      db.select().from(profiles),
    ]);

    const custMap = new Map(allCustomers.map((c) => [c.id, c]));
    const staffMap = new Map(allStaff.map((s) => [s.id, s]));

    let enriched = allOrders.map((o) => ({
      ...o,
      customer: custMap.get(o.customerId) || null,
      responsible: o.responsibleId ? staffMap.get(o.responsibleId) || null : null,
      items: allItems.filter((i) => i.orderId === o.id),
      balanceDue: round2(Math.max(0, o.totalAmount - o.paidAmount)),
    }));

    if (statusFilter && statusFilter !== 'ALL') {
      enriched = enriched.filter((o) => o.status === statusFilter);
    }

    if (search) {
      enriched = enriched.filter((o) =>
        `${o.code} ${o.title} ${o.customer?.name || ''} ${o.customer?.company || ''}`
          .toLowerCase()
          .includes(search)
      );
    }

    res.json(enriched);
  } catch (error) {
    console.error('Erro ao listar encomendas:', error);
    res.status(500).json({ error: 'Falha ao carregar encomendas.' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ error: 'ID inválido.' });

    const [order] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
    if (!order) return res.status(404).json({ error: 'Encomenda não encontrada.' });

    const [
      [customer],
      items,
      history,
      orderPayments,
      prodOrders,
      reservations,
      orderFiles,
      staff,
    ] = await Promise.all([
      db.select().from(customers).where(eq(customers.id, order.customerId)).limit(1),
      db.select().from(orderItems).where(eq(orderItems.orderId, id)),
      db
        .select()
        .from(orderStatusHistory)
        .where(eq(orderStatusHistory.orderId, id))
        .orderBy(desc(orderStatusHistory.createdAt)),
      db.select().from(payments).where(eq(payments.orderId, id)).orderBy(desc(payments.id)),
      db.select().from(productionOrders).where(eq(productionOrders.orderId, id)),
      db.select().from(stockReservations).where(eq(stockReservations.orderId, id)),
      db
        .select()
        .from(files)
        .where(and(eq(files.entityType, 'ORDER'), eq(files.entityId, id))),
      db.select().from(profiles),
    ]);

    const staffMap = new Map(staff.map((s) => [s.id, s]));

    res.json({
      ...order,
      customer: customer || null,
      responsible: order.responsibleId ? staffMap.get(order.responsibleId) || null : null,
      items,
      history: history.map((h) => ({
        ...h,
        changedByName: h.changedBy ? staffMap.get(h.changedBy)?.fullName || '' : '',
      })),
      payments: orderPayments,
      productionOrders: prodOrders,
      reservations,
      files: orderFiles,
      balanceDue: round2(Math.max(0, order.totalAmount - order.paidAmount)),
    });
  } catch (error) {
    console.error('Erro ao obter detalhe da encomenda:', error);
    res.status(500).json({ error: 'Falha ao carregar detalhe da encomenda.' });
  }
});

router.post(
  '/',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'COMERCIAL']),
  async (req: AuthRequest, res) => {
    try {
      const parsed = createOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
      }

      const data = parsed.data;
      const computedItems = data.items.map((item) => ({
        ...item,
        totalPrice: round2(Math.max(0, item.quantity * item.unitPrice - item.discount)),
      }));
      const subtotal = round2(computedItems.reduce((s, i) => s + i.totalPrice, 0));
      const appliedDesignFee = data.includeDesign ? round2(data.designFee) : 0;
      const discountAmount = round2(data.discountAmount);
      const totalAmount = round2(Math.max(0, subtotal + appliedDesignFee - discountAmount));
      const paidAmount = data.initialPayment ? round2(Math.min(totalAmount, data.initialPayment.amount)) : 0;

      const prefix = data.isDirectSale ? 'VND' : 'ENC';
      const code = await nextSequentialCode('orders', prefix, true);
      const title =
        data.title?.trim() ||
        (computedItems.length === 1
          ? computedItems[0].description
          : `${computedItems[0].description} (+${computedItems.length - 1} itens)`);

      const initialStatus = data.isDirectSale
        ? paidAmount >= totalAmount
          ? 'Entregue'
          : 'Aguardando pagamento'
        : 'Pedido recebido';

      const created = await db.transaction(async (tx) => {
        const [order] = await tx
          .insert(orders)
          .values({
            code,
            customerId: data.customerId,
            isDirectSale: data.isDirectSale,
            title,
            description: data.description,
            entryDate: data.entryDate || todayMaputo(),
            deliveryDeadline: data.deliveryDeadline,
            responsibleId: data.responsibleId ?? req.profile?.id,
            status: initialStatus,
            pricingTier: data.pricingTier,
            includeDesign: data.includeDesign,
            designFee: appliedDesignFee,
            subtotal,
            discountAmount,
            totalAmount,
            paidAmount,
            productionCost: 0,
            paymentTerms: data.paymentTerms,
            createdBy: req.profile?.id,
          })
          .returning();

        await tx.insert(orderItems).values(
          computedItems.map((i) => ({
            orderId: order.id,
            serviceId: i.serviceId ?? null,
            description: i.description,
            dimensions: i.dimensions,
            quantity: i.quantity,
            unitPrice: round2(i.unitPrice),
            discount: round2(i.discount),
            totalPrice: i.totalPrice,
          }))
        );

        await tx.insert(orderStatusHistory).values({
          orderId: order.id,
          previousStatus: null,
          newStatus: initialStatus,
          notes: data.isDirectSale ? 'Venda directa registada' : 'Encomenda registada',
          changedBy: req.profile?.id,
        });

        if (data.initialPayment && paidAmount > 0) {
          const receiptNumber = await nextSequentialCode('payments', 'REC', true);
          const openReg = await tx
            .select()
            .from(cashRegisters)
            .where(eq(cashRegisters.status, 'ABERTO'))
            .limit(1);
          const cashRegisterId = openReg[0]?.id ?? null;

          const [payment] = await tx
            .insert(payments)
            .values({
              receiptNumber,
              orderId: order.id,
              customerId: data.customerId,
              direction: 'RECEITA',
              paymentType: data.isDirectSale
                ? 'VENDA_DIRECTA'
                : paidAmount >= totalAmount
                  ? 'LIQUIDACAO'
                  : 'ADIANTAMENTO',
              method: data.initialPayment.method,
              amount: paidAmount,
              paymentDate: todayMaputo(),
              reference: data.initialPayment.reference || order.code,
              notes: `Pagamento inicial ${order.code}`,
              cashRegisterId,
              createdBy: req.profile?.id,
            })
            .returning();

          if (cashRegisterId) {
            await tx.insert(cashMovements).values({
              cashRegisterId,
              type: 'ENTRADA',
              category: data.isDirectSale ? 'Venda Directa' : 'Adiantamento de Encomenda',
              description: `${payment.receiptNumber} - ${order.code}`,
              amount: paidAmount,
              method: data.initialPayment.method,
              referenceType: 'PAYMENT',
              referenceId: payment.id,
              createdBy: req.profile?.id,
            });
          }
        }

        return order;
      });

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: data.isDirectSale ? 'CREATE_DIRECT_SALE' : 'CREATE_ORDER',
        entityType: 'ORDER',
        entityId: created.id,
        details: `${created.code} (${totalAmount} MZN)`,
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('Erro ao criar encomenda/venda:', error);
      res.status(500).json({ error: 'Falha ao registar venda/encomenda.' });
    }
  }
);

router.patch(
  '/:id/status',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'COMERCIAL', 'DESIGNER', 'PRODUCAO', 'FINANCEIRO']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const newStatus = String(req.body?.status || '');
      const notes = String(req.body?.notes || '');

      if (!ORDER_STATUSES.includes(newStatus as (typeof ORDER_STATUSES)[number])) {
        return res.status(400).json({ error: 'Estado inválido.' });
      }
      if (newStatus === 'Cancelado') {
        return res.status(400).json({ error: 'Use a acção de cancelamento com motivo autorizado.' });
      }

      const [existing] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
      if (!existing) return res.status(404).json({ error: 'Encomenda não encontrada.' });
      if (existing.status === 'Cancelado') {
        return res.status(400).json({ error: 'Não é possível alterar uma encomenda cancelada.' });
      }

      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(orders)
          .set({ status: newStatus, updatedAt: new Date() })
          .where(eq(orders.id, id))
          .returning();

        await tx.insert(orderStatusHistory).values({
          orderId: id,
          previousStatus: existing.status,
          newStatus,
          notes,
          changedBy: req.profile?.id,
        });

        return row;
      });

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'UPDATE_ORDER_STATUS',
        entityType: 'ORDER',
        entityId: id,
        details: `${existing.code}: ${existing.status} -> ${newStatus}`,
      });

      if (newStatus === 'Design em preparação') {
        await createNotification({
          targetRole: 'DESIGNER',
          title: 'Arte em Preparação',
          message: `Encomenda ${existing.code} aguarda preparação de design.`,
          type: 'INFO',
          entityType: 'ORDER',
          entityId: id,
        });
      } else if (newStatus === 'Em produção') {
        await createNotification({
          targetRole: 'PRODUCAO',
          title: 'Encomenda em Produção',
          message: `Encomenda ${existing.code} avançou para produção.`,
          type: 'INFO',
          entityType: 'ORDER',
          entityId: id,
        });
      }

      res.json(updated);
    } catch (error) {
      console.error('Erro ao actualizar estado da encomenda:', error);
      res.status(500).json({ error: 'Falha ao actualizar estado da encomenda.' });
    }
  }
);

router.post(
  '/:id/cancel',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'COMERCIAL']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const reason = String(req.body?.reason || '').trim();
      if (!reason || reason.length < 4) {
        return res.status(400).json({ error: 'Indique o motivo do cancelamento.' });
      }

      const result = await db.transaction(async (tx) => {
        const [existing] = await tx.select().from(orders).where(eq(orders.id, id)).limit(1);
        if (!existing) throw new Error('NOT_FOUND');
        if (existing.status === 'Cancelado') throw new Error('ALREADY_CANCELLED');

        // Libertar todas as reservas de stock activas desta encomenda (sem dupla dedução)
        const activeReservations = await tx
          .select()
          .from(stockReservations)
          .where(and(eq(stockReservations.orderId, id), eq(stockReservations.status, 'ATIVA')));

        for (const r of activeReservations) {
          const remaining = round2(Math.max(0, r.reservedQty - r.consumedQty));
          if (remaining > 0) {
            const [prod] = await tx
              .select()
              .from(products)
              .where(eq(products.id, r.productId))
              .limit(1);
            if (prod) {
              const newReserved = round2(Math.max(0, prod.reservedStock - remaining));
              await tx
                .update(products)
                .set({ reservedStock: newReserved, updatedAt: new Date() })
                .where(eq(products.id, prod.id));

              await tx.insert(stockMovements).values({
                productId: prod.id,
                type: 'LIBERTACAO',
                quantity: remaining,
                unitCost: prod.avgCost,
                previousStock: prod.currentStock,
                newStock: prod.currentStock,
                referenceType: 'ORDER',
                referenceId: id,
                reason: `Reserva libertada por cancelamento de ${existing.code}`,
                createdBy: req.profile?.id,
              });
            }
          }
          await tx
            .update(stockReservations)
            .set({ status: 'LIBERTADA', updatedAt: new Date() })
            .where(eq(stockReservations.id, r.id));
        }

        // Cancelar ordens de produção pendentes/reservadas e libertar materiais
        const prodOrders = await tx
          .select()
          .from(productionOrders)
          .where(eq(productionOrders.orderId, id));

        for (const po of prodOrders) {
          if (po.status !== 'CONCLUIDA' && po.status !== 'CANCELADA') {
            await tx
              .update(productionOrders)
              .set({ status: 'CANCELADA', updatedAt: new Date() })
              .where(eq(productionOrders.id, po.id));

            await tx
              .update(productionMaterials)
              .set({ status: 'LIBERTADO' })
              .where(
                and(
                  eq(productionMaterials.productionOrderId, po.id),
                  sql`${productionMaterials.status} IN ('PREVISTO', 'RESERVADO')`
                )
              );
          }
        }

        const [updated] = await tx
          .update(orders)
          .set({
            status: 'Cancelado',
            cancelReason: reason,
            cancelledBy: req.profile?.id,
            updatedAt: new Date(),
          })
          .where(eq(orders.id, id))
          .returning();

        await tx.insert(orderStatusHistory).values({
          orderId: id,
          previousStatus: existing.status,
          newStatus: 'Cancelado',
          notes: `Cancelado: ${reason}`,
          changedBy: req.profile?.id,
        });

        return { updated, releasedCount: activeReservations.length };
      });

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'CANCEL_ORDER',
        entityType: 'ORDER',
        entityId: id,
        details: `${result.updated.code} cancelada (${result.releasedCount} reservas libertadas): ${reason}`,
      });

      res.json(result.updated);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '';
      if (msg === 'NOT_FOUND') return res.status(404).json({ error: 'Encomenda não encontrada.' });
      if (msg === 'ALREADY_CANCELLED')
        return res.status(400).json({ error: 'Esta encomenda já se encontra cancelada.' });
      console.error('Erro ao cancelar encomenda:', error);
      res.status(500).json({ error: 'Falha ao cancelar encomenda.' });
    }
  }
);

export default router;
