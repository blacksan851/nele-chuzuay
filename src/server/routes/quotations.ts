import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  customers,
  orderItems,
  orderStatusHistory,
  orders,
  quotationItems,
  quotations,
} from '../../db/schema.ts';
import { type AuthRequest, requireRole } from '../../middleware/auth.ts';
import {
  addDaysMaputo,
  createNotification,
  logAudit,
  nextSequentialCode,
  round2,
  todayMaputo,
} from '../utils.ts';

const router = Router();

const itemSchema = z.object({
  serviceId: z.number().int().positive().nullable().optional(),
  description: z.string().min(2),
  dimensions: z.string().optional().default(''),
  quantity: z.number().positive(),
  unitPrice: z.number().min(0),
  discount: z.number().min(0).default(0),
});

const quotationSchema = z.object({
  customerId: z.number().int().positive(),
  issueDate: z.string().optional(),
  validUntil: z.string().optional(),
  deliveryDeadline: z.string().optional().default(''),
  paymentTerms: z.string().optional().default('50% na adjudicação, 50% na entrega'),
  pricingTier: z.enum(['CLIENTE_FINAL', 'REVENDEDOR']).default('CLIENTE_FINAL'),
  includeDesign: z.boolean().default(false),
  designFee: z.number().min(0).default(500),
  discountAmount: z.number().min(0).default(0),
  notes: z.string().optional().default(''),
  items: z.array(itemSchema).min(1, 'Adicione pelo menos um serviço ao orçamento'),
});

router.get('/', async (_req, res) => {
  try {
    const [allQuotes, allItems, allCustomers] = await Promise.all([
      db.select().from(quotations).orderBy(desc(quotations.id)),
      db.select().from(quotationItems),
      db.select().from(customers),
    ]);

    const custMap = new Map(allCustomers.map((c) => [c.id, c]));

    const enriched = allQuotes.map((q) => ({
      ...q,
      customer: custMap.get(q.customerId) || null,
      items: allItems.filter((i) => i.quotationId === q.id),
    }));

    res.json(enriched);
  } catch (error) {
    console.error('Erro ao listar orçamentos:', error);
    res.status(500).json({ error: 'Falha ao carregar orçamentos.' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ error: 'ID inválido.' });

    const [quote] = await db.select().from(quotations).where(eq(quotations.id, id)).limit(1);
    if (!quote) return res.status(404).json({ error: 'Orçamento não encontrado.' });

    const [items, [customer]] = await Promise.all([
      db.select().from(quotationItems).where(eq(quotationItems.quotationId, id)),
      db.select().from(customers).where(eq(customers.id, quote.customerId)).limit(1),
    ]);

    res.json({ ...quote, items, customer: customer || null });
  } catch (error) {
    console.error('Erro ao obter orçamento:', error);
    res.status(500).json({ error: 'Falha ao carregar orçamento.' });
  }
});

router.post(
  '/',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'COMERCIAL']),
  async (req: AuthRequest, res) => {
    try {
      const parsed = quotationSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
      }

      const data = parsed.data;
      const computedItems = data.items.map((item) => {
        const lineTotal = round2(Math.max(0, item.quantity * item.unitPrice - item.discount));
        return { ...item, totalPrice: lineTotal };
      });
      const subtotal = round2(computedItems.reduce((sum, i) => sum + i.totalPrice, 0));
      const appliedDesignFee = data.includeDesign ? round2(data.designFee) : 0;
      const discountAmount = round2(data.discountAmount);
      const totalAmount = round2(Math.max(0, subtotal + appliedDesignFee - discountAmount));
      const code = await nextSequentialCode('quotations', 'ORC', true);

      const created = await db.transaction(async (tx) => {
        const [quote] = await tx
          .insert(quotations)
          .values({
            code,
            customerId: data.customerId,
            issueDate: data.issueDate || todayMaputo(),
            validUntil: data.validUntil || addDaysMaputo(15),
            deliveryDeadline: data.deliveryDeadline,
            paymentTerms: data.paymentTerms,
            status: 'ENVIADO',
            pricingTier: data.pricingTier,
            includeDesign: data.includeDesign,
            designFee: appliedDesignFee,
            subtotal,
            discountAmount,
            totalAmount,
            notes: data.notes,
            createdBy: req.profile?.id,
          })
          .returning();

        await tx.insert(quotationItems).values(
          computedItems.map((i) => ({
            quotationId: quote.id,
            serviceId: i.serviceId ?? null,
            description: i.description,
            dimensions: i.dimensions,
            quantity: i.quantity,
            unitPrice: round2(i.unitPrice),
            discount: round2(i.discount),
            totalPrice: i.totalPrice,
          }))
        );

        return quote;
      });

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'CREATE_QUOTATION',
        entityType: 'QUOTATION',
        entityId: created.id,
        details: `${created.code} (${totalAmount} MZN)`,
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('Erro ao criar orçamento:', error);
      res.status(500).json({ error: 'Falha ao criar orçamento.' });
    }
  }
);

router.patch(
  '/:id/status',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'COMERCIAL']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const status = String(req.body?.status || '');
      const allowed = ['RASCUNHO', 'ENVIADO', 'APROVADO', 'REJEITADO', 'CANCELADO'];
      if (!allowed.includes(status)) {
        return res.status(400).json({ error: 'Estado de orçamento inválido.' });
      }

      const [updated] = await db
        .update(quotations)
        .set({ status, updatedAt: new Date() })
        .where(eq(quotations.id, id))
        .returning();

      if (!updated) return res.status(404).json({ error: 'Orçamento não encontrado.' });

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'UPDATE_QUOTATION_STATUS',
        entityType: 'QUOTATION',
        entityId: updated.id,
        details: `${updated.code} -> ${status}`,
      });

      res.json(updated);
    } catch (error) {
      console.error('Erro ao actualizar estado do orçamento:', error);
      res.status(500).json({ error: 'Falha ao actualizar estado do orçamento.' });
    }
  }
);

router.post(
  '/:id/convert',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'COMERCIAL']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (Number.isNaN(id)) return res.status(400).json({ error: 'ID inválido.' });

      const result = await db.transaction(async (tx) => {
        const [quote] = await tx.select().from(quotations).where(eq(quotations.id, id)).limit(1);
        if (!quote) throw new Error('NOT_FOUND');
        if (quote.convertedOrderId) throw new Error('ALREADY_CONVERTED');
        if (quote.status === 'CANCELADO' || quote.status === 'REJEITADO') {
          throw new Error('INVALID_STATUS');
        }

        const items = await tx
          .select()
          .from(quotationItems)
          .where(eq(quotationItems.quotationId, id));

        const orderCode = await nextSequentialCode('orders', 'ENC', true);
        const title =
          items.length === 1
            ? items[0].description
            : `${items[0]?.description || 'Encomenda'} (+${items.length - 1} itens)`;

        const [order] = await tx
          .insert(orders)
          .values({
            code: orderCode,
            customerId: quote.customerId,
            quotationId: quote.id,
            isDirectSale: false,
            title,
            description: quote.notes || '',
            entryDate: todayMaputo(),
            deliveryDeadline: quote.deliveryDeadline || '',
            responsibleId: req.profile?.id,
            status: 'Pedido recebido',
            pricingTier: quote.pricingTier || 'CLIENTE_FINAL',
            includeDesign: quote.includeDesign ?? false,
            designFee: quote.designFee ?? 0,
            subtotal: quote.subtotal,
            discountAmount: quote.discountAmount,
            totalAmount: quote.totalAmount,
            paidAmount: 0,
            productionCost: 0,
            paymentTerms: quote.paymentTerms || '',
            createdBy: req.profile?.id,
          })
          .returning();

        if (items.length > 0) {
          await tx.insert(orderItems).values(
            items.map((item) => ({
              orderId: order.id,
              serviceId: item.serviceId,
              description: item.description,
              dimensions: item.dimensions || '',
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              discount: item.discount,
              totalPrice: item.totalPrice,
            }))
          );
        }

        await tx.insert(orderStatusHistory).values({
          orderId: order.id,
          previousStatus: null,
          newStatus: 'Pedido recebido',
          notes: `Convertido do orçamento ${quote.code}`,
          changedBy: req.profile?.id,
        });

        await tx
          .update(quotations)
          .set({
            status: 'CONVERTIDO',
            convertedOrderId: order.id,
            updatedAt: new Date(),
          })
          .where(eq(quotations.id, quote.id));

        return { order, quote };
      });

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'CONVERT_QUOTATION_TO_ORDER',
        entityType: 'ORDER',
        entityId: result.order.id,
        details: `${result.quote.code} -> ${result.order.code}`,
      });

      await createNotification({
        targetRole: 'DESIGNER',
        title: 'Nova Encomenda Recebida',
        message: `A encomenda ${result.order.code} foi criada a partir do orçamento ${result.quote.code}.`,
        type: 'INFO',
        entityType: 'ORDER',
        entityId: result.order.id,
      });

      res.status(201).json(result.order);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '';
      if (msg === 'NOT_FOUND') return res.status(404).json({ error: 'Orçamento não encontrado.' });
      if (msg === 'ALREADY_CONVERTED')
        return res.status(409).json({ error: 'Este orçamento já foi convertido em encomenda.' });
      if (msg === 'INVALID_STATUS')
        return res.status(400).json({ error: 'Não é possível converter orçamento cancelado ou rejeitado.' });
      console.error('Erro ao converter orçamento:', error);
      res.status(500).json({ error: 'Falha ao converter orçamento em encomenda.' });
    }
  }
);

export default router;
