import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  cashMovements,
  cashRegisters,
  payments,
  products,
  purchaseItems,
  purchases,
  stockMovements,
  suppliers,
} from '../../db/schema.ts';
import { type AuthRequest, requireRole } from '../../middleware/auth.ts';
import { logAudit, nextSequentialCode, round2, todayMaputo } from '../utils.ts';

const router = Router();

router.get('/suppliers', async (_req, res) => {
  try {
    const [allSuppliers, allPurchases] = await Promise.all([
      db.select().from(suppliers).orderBy(suppliers.name),
      db.select().from(purchases),
    ]);

    const enriched = allSuppliers
      .filter((s) => !s.archived)
      .map((s) => {
        const supPurchases = allPurchases.filter((p) => p.supplierId === s.id && p.status !== 'CANCELADA');
        const totalBought = round2(supPurchases.reduce((acc, p) => acc + p.totalAmount, 0));
        const totalPaid = round2(supPurchases.reduce((acc, p) => acc + p.paidAmount, 0));
        return {
          ...s,
          purchaseCount: supPurchases.length,
          totalBought,
          totalPaid,
          totalPending: round2(Math.max(0, totalBought - totalPaid)),
        };
      });

    res.json(enriched);
  } catch (error) {
    console.error('Erro ao listar fornecedores:', error);
    res.status(500).json({ error: 'Falha ao carregar fornecedores.' });
  }
});

const supplierSchema = z.object({
  name: z.string().min(2),
  contactName: z.string().optional().default(''),
  phone: z.string().min(4),
  whatsapp: z.string().optional().default(''),
  email: z.string().optional().default(''),
  address: z.string().optional().default(''),
  nuit: z.string().optional().default(''),
  notes: z.string().optional().default(''),
});

router.post(
  '/suppliers',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'ARMAZEM']),
  async (req: AuthRequest, res) => {
    try {
      const parsed = supplierSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Dados inválidos.' });
      const code = await nextSequentialCode('suppliers', 'FOR', false);
      const [created] = await db
        .insert(suppliers)
        .values({ ...parsed.data, code })
        .returning();

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'CREATE_SUPPLIER',
        entityType: 'SUPPLIER',
        entityId: created.id,
        details: `${created.code} - ${created.name}`,
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('Erro ao criar fornecedor:', error);
      res.status(500).json({ error: 'Falha ao registar fornecedor.' });
    }
  }
);

router.put(
  '/suppliers/:id',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'ARMAZEM']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const parsed = supplierSchema.safeParse(req.body);
      if (!parsed.success || Number.isNaN(id)) return res.status(400).json({ error: 'Dados inválidos.' });
      const [updated] = await db
        .update(suppliers)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(suppliers.id, id))
        .returning();
      res.json(updated || null);
    } catch (error) {
      console.error('Erro ao actualizar fornecedor:', error);
      res.status(500).json({ error: 'Falha ao actualizar fornecedor.' });
    }
  }
);

router.get('/', async (_req, res) => {
  try {
    const [allPurchases, allItems, allSuppliers, allProducts] = await Promise.all([
      db.select().from(purchases).orderBy(desc(purchases.id)),
      db.select().from(purchaseItems),
      db.select().from(suppliers),
      db.select().from(products),
    ]);

    const supMap = new Map(allSuppliers.map((s) => [s.id, s]));
    const prodMap = new Map(allProducts.map((p) => [p.id, p]));

    const enriched = allPurchases.map((p) => ({
      ...p,
      supplier: supMap.get(p.supplierId) || null,
      pendingAmount: round2(Math.max(0, p.totalAmount - p.paidAmount)),
      items: allItems
        .filter((i) => i.purchaseId === p.id)
        .map((i) => ({
          ...i,
          productName: prodMap.get(i.productId)?.name || '',
          productSku: prodMap.get(i.productId)?.sku || '',
          unit: prodMap.get(i.productId)?.unit || '',
        })),
    }));

    res.json(enriched);
  } catch (error) {
    console.error('Erro ao listar compras:', error);
    res.status(500).json({ error: 'Falha ao carregar compras.' });
  }
});

const purchaseSchema = z.object({
  supplierId: z.number().int().positive(),
  invoiceNumber: z.string().optional().default(''),
  purchaseDate: z.string().optional(),
  notes: z.string().optional().default(''),
  receiveImmediately: z.boolean().optional().default(false),
  paidAmount: z.number().min(0).optional().default(0),
  paymentMethod: z.string().optional().default('Transferência Bancária'),
  items: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        quantity: z.number().positive(),
        unitCost: z.number().min(0),
      })
    )
    .min(1),
});

router.post(
  '/',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'ARMAZEM', 'FINANCEIRO']),
  async (req: AuthRequest, res) => {
    try {
      const parsed = purchaseSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Dados de compra inválidos.' });
      const data = parsed.data;
      const code = await nextSequentialCode('purchases', 'CMP', true);

      const itemsComputed = data.items.map((i) => ({
        ...i,
        quantity: round2(i.quantity),
        unitCost: round2(i.unitCost),
        totalCost: round2(i.quantity * i.unitCost),
      }));
      const totalAmount = round2(itemsComputed.reduce((s, i) => s + i.totalCost, 0));
      const paidAmount = round2(Math.min(totalAmount, data.paidAmount || 0));

      const created = await db.transaction(async (tx) => {
        const [purchase] = await tx
          .insert(purchases)
          .values({
            code,
            supplierId: data.supplierId,
            invoiceNumber: data.invoiceNumber,
            purchaseDate: data.purchaseDate || todayMaputo(),
            status: data.receiveImmediately ? 'RECEBIDA' : 'PENDENTE',
            totalAmount,
            paidAmount,
            notes: data.notes,
            receivedAt: data.receiveImmediately ? new Date() : null,
            receivedBy: data.receiveImmediately ? req.profile?.id : null,
            createdBy: req.profile?.id,
          })
          .returning();

        await tx.insert(purchaseItems).values(
          itemsComputed.map((i) => ({
            purchaseId: purchase.id,
            productId: i.productId,
            quantity: i.quantity,
            unitCost: i.unitCost,
            totalCost: i.totalCost,
          }))
        );

        if (data.receiveImmediately) {
          for (const item of itemsComputed) {
            const [prod] = await tx
              .select()
              .from(products)
              .where(eq(products.id, item.productId))
              .limit(1);
            if (prod) {
              const newStock = round2(prod.currentStock + item.quantity);
              const totalVal = prod.currentStock * prod.avgCost + item.quantity * item.unitCost;
              const newAvgCost = newStock > 0 ? round2(totalVal / newStock) : item.unitCost;

              await tx
                .update(products)
                .set({
                  currentStock: newStock,
                  purchasePrice: item.unitCost,
                  avgCost: newAvgCost,
                  updatedAt: new Date(),
                })
                .where(eq(products.id, prod.id));

              await tx.insert(stockMovements).values({
                productId: prod.id,
                type: 'ENTRADA',
                quantity: item.quantity,
                unitCost: item.unitCost,
                previousStock: prod.currentStock,
                newStock,
                referenceType: 'PURCHASE',
                referenceId: purchase.id,
                reason: `Entrada automática da compra ${purchase.code}`,
                createdBy: req.profile?.id,
              });
            }
          }
        }

        if (paidAmount > 0) {
          const receiptNumber = await nextSequentialCode('payments', 'PAG', true);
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
              purchaseId: purchase.id,
              supplierId: data.supplierId,
              direction: 'PAGAMENTO_FORNECEDOR',
              paymentType: paidAmount >= totalAmount ? 'LIQUIDACAO' : 'PARCIAL',
              method: data.paymentMethod,
              amount: paidAmount,
              paymentDate: data.purchaseDate || todayMaputo(),
              reference: purchase.code,
              notes: `Pagamento compra ${purchase.code}`,
              cashRegisterId,
              createdBy: req.profile?.id,
            })
            .returning();

          if (cashRegisterId && data.paymentMethod === 'Numerário') {
            await tx.insert(cashMovements).values({
              cashRegisterId,
              type: 'SAIDA',
              category: 'Compra de materiais',
              description: `${payment.receiptNumber} - Compra ${purchase.code}`,
              amount: paidAmount,
              method: data.paymentMethod,
              referenceType: 'PAYMENT',
              referenceId: payment.id,
              createdBy: req.profile?.id,
            });
          }
        }

        return purchase;
      });

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'CREATE_PURCHASE',
        entityType: 'PURCHASE',
        entityId: created.id,
        details: `${created.code} (${totalAmount} MZN, recepção=${data.receiveImmediately})`,
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('Erro ao registar compra:', error);
      res.status(500).json({ error: 'Falha ao registar compra.' });
    }
  }
);

// Confirmar recepção e dar entrada automática no stock (transaccional, sem duplicação)
router.post(
  '/:id/receive',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'ARMAZEM']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (Number.isNaN(id)) return res.status(400).json({ error: 'ID inválido.' });

      const updated = await db.transaction(async (tx) => {
        const [purchase] = await tx.select().from(purchases).where(eq(purchases.id, id)).limit(1);
        if (!purchase) throw new Error('NOT_FOUND');
        if (purchase.status === 'RECEBIDA') throw new Error('ALREADY_RECEIVED');
        if (purchase.status === 'CANCELADA') throw new Error('CANCELLED');

        const items = await tx
          .select()
          .from(purchaseItems)
          .where(eq(purchaseItems.purchaseId, id));

        for (const item of items) {
          const [prod] = await tx
            .select()
            .from(products)
            .where(eq(products.id, item.productId))
            .limit(1);
          if (prod) {
            const newStock = round2(prod.currentStock + item.quantity);
            const totalVal = prod.currentStock * prod.avgCost + item.quantity * item.unitCost;
            const newAvgCost = newStock > 0 ? round2(totalVal / newStock) : item.unitCost;

            await tx
              .update(products)
              .set({
                currentStock: newStock,
                purchasePrice: item.unitCost,
                avgCost: newAvgCost,
                updatedAt: new Date(),
              })
              .where(eq(products.id, prod.id));

            await tx.insert(stockMovements).values({
              productId: prod.id,
              type: 'ENTRADA',
              quantity: item.quantity,
              unitCost: item.unitCost,
              previousStock: prod.currentStock,
              newStock,
              referenceType: 'PURCHASE',
              referenceId: purchase.id,
              reason: `Recepção confirmada da compra ${purchase.code}`,
              createdBy: req.profile?.id,
            });
          }
        }

        const [row] = await tx
          .update(purchases)
          .set({
            status: 'RECEBIDA',
            receivedAt: new Date(),
            receivedBy: req.profile?.id,
            updatedAt: new Date(),
          })
          .where(eq(purchases.id, id))
          .returning();

        return row;
      });

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'RECEIVE_PURCHASE',
        entityType: 'PURCHASE',
        entityId: id,
        details: `${updated.code} recebida e stock actualizado`,
      });

      res.json(updated);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '';
      if (msg === 'NOT_FOUND') return res.status(404).json({ error: 'Compra não encontrada.' });
      if (msg === 'ALREADY_RECEIVED')
        return res.status(400).json({ error: 'Esta compra já deu entrada no stock.' });
      if (msg === 'CANCELLED')
        return res.status(400).json({ error: 'Esta compra foi cancelada.' });
      console.error('Erro ao receber compra:', error);
      res.status(500).json({ error: 'Falha ao confirmar recepção de compra.' });
    }
  }
);

router.post(
  '/:id/pay',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'FINANCEIRO']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const amount = round2(Number(req.body?.amount || 0));
      const method = String(req.body?.method || 'Transferência Bancária');
      if (amount <= 0) return res.status(400).json({ error: 'Valor deve ser positivo.' });

      const updated = await db.transaction(async (tx) => {
        const [purchase] = await tx.select().from(purchases).where(eq(purchases.id, id)).limit(1);
        if (!purchase) throw new Error('NOT_FOUND');
        const pending = round2(purchase.totalAmount - purchase.paidAmount);
        if (amount > pending + 0.01) {
          throw new Error(`EXCEEDS_PENDING:${pending}`);
        }

        const newPaid = round2(purchase.paidAmount + amount);
        const receiptNumber = await nextSequentialCode('payments', 'PAG', true);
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
            purchaseId: purchase.id,
            supplierId: purchase.supplierId,
            direction: 'PAGAMENTO_FORNECEDOR',
            paymentType: newPaid >= purchase.totalAmount ? 'LIQUIDACAO' : 'PARCIAL',
            method,
            amount,
            paymentDate: todayMaputo(),
            reference: purchase.code,
            notes: `Pagamento fornecedor ${purchase.code}`,
            cashRegisterId,
            createdBy: req.profile?.id,
          })
          .returning();

        if (cashRegisterId && method === 'Numerário') {
          await tx.insert(cashMovements).values({
            cashRegisterId,
            type: 'SAIDA',
            category: 'Compra de materiais',
            description: `${payment.receiptNumber} - ${purchase.code}`,
            amount,
            method,
            referenceType: 'PAYMENT',
            referenceId: payment.id,
            createdBy: req.profile?.id,
          });
        }

        const [row] = await tx
          .update(purchases)
          .set({ paidAmount: newPaid, updatedAt: new Date() })
          .where(eq(purchases.id, id))
          .returning();

        return row;
      });

      res.json(updated);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '';
      if (msg === 'NOT_FOUND') return res.status(404).json({ error: 'Compra não encontrada.' });
      if (msg.startsWith('EXCEEDS_PENDING:')) {
        return res.status(400).json({ error: `Valor excede o pendente (${msg.split(':')[1]} MZN).` });
      }
      console.error('Erro ao pagar compra:', error);
      res.status(500).json({ error: 'Falha ao registar pagamento de compra.' });
    }
  }
);

export default router;
