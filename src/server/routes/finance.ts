import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  cashMovements,
  cashRegisters,
  customers,
  expenseCategories,
  expenses,
  orderStatusHistory,
  orders,
  payments,
  profiles,
  purchases,
  suppliers,
} from '../../db/schema.ts';
import { type AuthRequest, requireRole } from '../../middleware/auth.ts';
import { logAudit, nextSequentialCode, round2, todayMaputo } from '../utils.ts';

const router = Router();

router.get('/summary', async (_req, res) => {
  try {
    const [
      allRegisters,
      allMovements,
      allPayments,
      allExpenses,
      expCats,
      allOrders,
      allPurchases,
      allCustomers,
      allSuppliers,
      allStaff,
    ] = await Promise.all([
      db.select().from(cashRegisters).orderBy(desc(cashRegisters.id)),
      db.select().from(cashMovements).orderBy(desc(cashMovements.createdAt)),
      db.select().from(payments).orderBy(desc(payments.id)),
      db.select().from(expenses).orderBy(desc(expenses.id)),
      db.select().from(expenseCategories).orderBy(expenseCategories.name),
      db.select().from(orders),
      db.select().from(purchases),
      db.select().from(customers),
      db.select().from(suppliers),
      db.select().from(profiles),
    ]);

    const custMap = new Map(allCustomers.map((c) => [c.id, c]));
    const supMap = new Map(allSuppliers.map((s) => [s.id, s]));
    const catMap = new Map(expCats.map((c) => [c.id, c.name]));
    const staffMap = new Map(allStaff.map((s) => [s.id, s.fullName]));
    const orderMap = new Map(allOrders.map((o) => [o.id, o]));

    const openRegister = allRegisters.find((r) => r.status === 'ABERTO') || null;
    const registerMovements = openRegister
      ? allMovements.filter((m) => m.cashRegisterId === openRegister.id)
      : [];

    const totalEntradasCaixa = round2(
      registerMovements.filter((m) => m.type === 'ENTRADA').reduce((s, m) => s + m.amount, 0)
    );
    const totalSaidasCaixa = round2(
      registerMovements.filter((m) => m.type === 'SAIDA').reduce((s, m) => s + m.amount, 0)
    );
    const currentCashBalance = openRegister
      ? round2(openRegister.openingBalance + totalEntradasCaixa - totalSaidasCaixa)
      : 0;

    const activeOrders = allOrders.filter((o) => o.status !== 'Cancelado');
    const totalFacturado = round2(activeOrders.reduce((s, o) => s + o.totalAmount, 0));
    const totalRecebido = round2(
      allPayments.filter((p) => p.direction === 'RECEITA').reduce((s, p) => s + p.amount, 0)
    );
    const totalPorReceber = round2(
      activeOrders.reduce((s, o) => s + Math.max(0, o.totalAmount - o.paidAmount), 0)
    );
    const totalDespesas = round2(allExpenses.reduce((s, e) => s + e.amount, 0));
    const totalCustosProducao = round2(activeOrders.reduce((s, o) => s + o.productionCost, 0));
    const resultadoOperacional = round2(totalFacturado - totalCustosProducao - totalDespesas);
    const fluxoCaixaLiquido = round2(
      totalRecebido -
        allExpenses.reduce((s, e) => s + e.paidAmount, 0) -
        allPayments
          .filter((p) => p.direction === 'PAGAMENTO_FORNECEDOR')
          .reduce((s, p) => s + p.amount, 0)
    );

    const receivables = activeOrders
      .filter((o) => o.totalAmount - o.paidAmount > 0.01)
      .map((o) => ({
        ...o,
        customerName: custMap.get(o.customerId)?.name || '',
        customerPhone: custMap.get(o.customerId)?.phone || '',
        balanceDue: round2(o.totalAmount - o.paidAmount),
      }));

    const payablesPurchases = allPurchases
      .filter((p) => p.status !== 'CANCELADA' && p.totalAmount - p.paidAmount > 0.01)
      .map((p) => ({
        id: p.id,
        kind: 'COMPRA' as const,
        code: p.code,
        entityName: supMap.get(p.supplierId)?.name || '',
        date: p.purchaseDate,
        total: p.totalAmount,
        paid: p.paidAmount,
        pending: round2(p.totalAmount - p.paidAmount),
      }));

    const payablesExpenses = allExpenses
      .filter((e) => e.amount - e.paidAmount > 0.01)
      .map((e) => ({
        id: e.id,
        kind: 'DESPESA' as const,
        code: e.code,
        entityName: e.description,
        date: e.dueDate || e.expenseDate,
        total: e.amount,
        paid: e.paidAmount,
        pending: round2(e.amount - e.paidAmount),
      }));

    res.json({
      openRegister: openRegister
        ? {
            ...openRegister,
            openedByName: staffMap.get(openRegister.openedBy) || '',
            totalEntradas: totalEntradasCaixa,
            totalSaidas: totalSaidasCaixa,
            currentBalance: currentCashBalance,
            movements: registerMovements,
          }
        : null,
      registersHistory: allRegisters.map((r) => ({
        ...r,
        openedByName: staffMap.get(r.openedBy) || '',
        closedByName: r.closedBy ? staffMap.get(r.closedBy) || '' : '',
      })),
      payments: allPayments.map((p) => ({
        ...p,
        customerName: p.customerId ? custMap.get(p.customerId)?.name || '' : '',
        supplierName: p.supplierId ? supMap.get(p.supplierId)?.name || '' : '',
        orderCode: p.orderId ? orderMap.get(p.orderId)?.code || '' : '',
      })),
      expenses: allExpenses.map((e) => ({
        ...e,
        categoryName: catMap.get(e.categoryId) || '',
        supplierName: e.supplierId ? supMap.get(e.supplierId)?.name || '' : '',
      })),
      expenseCategories: expCats,
      receivables,
      payables: [...payablesPurchases, ...payablesExpenses],
      kpis: {
        totalFacturado,
        totalRecebido,
        totalPorReceber,
        totalDespesas,
        totalCustosProducao,
        resultadoOperacional,
        fluxoCaixaLiquido,
      },
    });
  } catch (error) {
    console.error('Erro no módulo financeiro:', error);
    res.status(500).json({ error: 'Falha ao carregar dados financeiros.' });
  }
});

router.post(
  '/cash-register/open',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'FINANCEIRO']),
  async (req: AuthRequest, res) => {
    try {
      const openingBalance = round2(Number(req.body?.openingBalance || 0));
      const notes = String(req.body?.notes || '');
      if (openingBalance < 0) return res.status(400).json({ error: 'Saldo inicial inválido.' });

      const existing = await db
        .select()
        .from(cashRegisters)
        .where(eq(cashRegisters.status, 'ABERTO'))
        .limit(1);
      if (existing.length > 0) {
        return res.status(409).json({ error: 'Já existe um caixa aberto. Feche-o primeiro.' });
      }

      const [created] = await db
        .insert(cashRegisters)
        .values({
          openDate: todayMaputo(),
          openedBy: req.profile!.id,
          openingBalance,
          status: 'ABERTO',
          notes,
        })
        .returning();

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'OPEN_CASH_REGISTER',
        entityType: 'CASH_REGISTER',
        entityId: created.id,
        details: `Caixa aberto com saldo inicial ${openingBalance} MZN`,
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('Erro ao abrir caixa:', error);
      res.status(500).json({ error: 'Falha ao abrir caixa diário.' });
    }
  }
);

router.post(
  '/cash-register/close',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'FINANCEIRO']),
  async (req: AuthRequest, res) => {
    try {
      const closingBalance = round2(Number(req.body?.closingBalance ?? 0));
      const notes = String(req.body?.notes || '');

      const [openReg] = await db
        .select()
        .from(cashRegisters)
        .where(eq(cashRegisters.status, 'ABERTO'))
        .limit(1);
      if (!openReg) return res.status(404).json({ error: 'Nenhum caixa aberto encontrado.' });

      const movs = await db
        .select()
        .from(cashMovements)
        .where(eq(cashMovements.cashRegisterId, openReg.id));

      const entradas = movs.filter((m) => m.type === 'ENTRADA').reduce((s, m) => s + m.amount, 0);
      const saidas = movs.filter((m) => m.type === 'SAIDA').reduce((s, m) => s + m.amount, 0);
      const expectedBalance = round2(openReg.openingBalance + entradas - saidas);

      const [closed] = await db
        .update(cashRegisters)
        .set({
          closedAt: new Date(),
          closedBy: req.profile!.id,
          closingBalance,
          expectedBalance,
          status: 'FECHADO',
          notes: notes || openReg.notes,
        })
        .where(eq(cashRegisters.id, openReg.id))
        .returning();

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'CLOSE_CASH_REGISTER',
        entityType: 'CASH_REGISTER',
        entityId: closed.id,
        details: `Caixa fechado: esperado ${expectedBalance} MZN, contado ${closingBalance} MZN`,
      });

      res.json(closed);
    } catch (error) {
      console.error('Erro ao fechar caixa:', error);
      res.status(500).json({ error: 'Falha ao fechar caixa.' });
    }
  }
);

const paymentSchema = z.object({
  orderId: z.number().int().positive().nullable().optional(),
  customerId: z.number().int().positive().nullable().optional(),
  paymentType: z.enum(['ADIANTAMENTO', 'PARCIAL', 'LIQUIDACAO', 'VENDA_DIRECTA', 'OUTRO']),
  method: z.string().min(2),
  amount: z.number().positive(),
  paymentDate: z.string().optional(),
  reference: z.string().optional().default(''),
  notes: z.string().optional().default(''),
  requireFullSettlement: z.boolean().optional().default(false),
});

router.post(
  '/payments',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'FINANCEIRO', 'COMERCIAL']),
  async (req: AuthRequest, res) => {
    try {
      const parsed = paymentSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Dados de pagamento inválidos.' });
      const data = parsed.data;
      const amount = round2(data.amount);

      const created = await db.transaction(async (tx) => {
        let customerId = data.customerId ?? null;
        let orderCode = '';

        if (data.orderId) {
          const [order] = await tx
            .select()
            .from(orders)
            .where(eq(orders.id, data.orderId))
            .limit(1);
          if (!order) throw new Error('ORDER_NOT_FOUND');
          if (order.status === 'Cancelado') throw new Error('ORDER_CANCELLED');

          const balanceDue = round2(Math.max(0, order.totalAmount - order.paidAmount));
          if (amount > balanceDue + 0.01) {
            throw new Error(`EXCEEDS_BALANCE:${balanceDue}`);
          }
          if (data.requireFullSettlement && amount + 0.01 < balanceDue) {
            throw new Error(`INCOMPLETE_SETTLEMENT:${balanceDue}`);
          }

          customerId = order.customerId;
          orderCode = order.code;
          const newPaid = round2(Math.min(order.totalAmount, order.paidAmount + amount));
          const isFullyPaid = newPaid >= order.totalAmount - 0.01;
          let nextStatus = order.status;
          if (order.status === 'Aguardando pagamento' && isFullyPaid) {
            nextStatus = order.isDirectSale ? 'Entregue' : 'Design em preparação';
          }

          await tx
            .update(orders)
            .set({
              paidAmount: newPaid,
              status: nextStatus,
              updatedAt: new Date(),
            })
            .where(eq(orders.id, order.id));

          if (nextStatus !== order.status) {
            await tx.insert(orderStatusHistory).values({
              orderId: order.id,
              previousStatus: order.status,
              newStatus: nextStatus,
              notes: 'Pagamento integral concluído sem valores pendentes',
              changedBy: req.profile?.id,
            });
          }
        }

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
            orderId: data.orderId ?? null,
            customerId,
            direction: 'RECEITA',
            paymentType: data.paymentType,
            method: data.method,
            amount,
            paymentDate: data.paymentDate || todayMaputo(),
            reference: data.reference || orderCode,
            notes: data.notes,
            cashRegisterId,
            createdBy: req.profile?.id,
          })
          .returning();

        if (cashRegisterId) {
          await tx.insert(cashMovements).values({
            cashRegisterId,
            type: 'ENTRADA',
            category: data.paymentType,
            description: `${payment.receiptNumber}${orderCode ? ` · ${orderCode}` : ''}`,
            amount,
            method: data.method,
            referenceType: 'PAYMENT',
            referenceId: payment.id,
            createdBy: req.profile?.id,
          });
        }

        return payment;
      });

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'CREATE_PAYMENT',
        entityType: 'PAYMENT',
        entityId: created.id,
        details: `${created.receiptNumber} - ${amount} MZN (${data.method})`,
      });

      res.status(201).json(created);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '';
      if (msg === 'ORDER_NOT_FOUND')
        return res.status(404).json({ error: 'Encomenda não encontrada.' });
      if (msg === 'ORDER_CANCELLED')
        return res.status(400).json({ error: 'Não é possível receber pagamento de encomenda cancelada.' });
      if (msg.startsWith('EXCEEDS_BALANCE:')) {
        return res
          .status(400)
          .json({ error: `O valor excede o saldo em dívida (${msg.split(':')[1]} MZN).` });
      }
      if (msg.startsWith('INCOMPLETE_SETTLEMENT:')) {
        return res
          .status(400)
          .json({
            error: `Finalize o pagamento integral da factura (${msg.split(':')[1]} MZN) sem deixar saldo pendente.`,
          });
      }
      console.error('Erro ao registar pagamento:', error);
      res.status(500).json({ error: 'Falha ao registar pagamento.' });
    }
  }
);

const expenseSchema = z.object({
  categoryId: z.number().int().positive(),
  supplierId: z.number().int().positive().nullable().optional(),
  description: z.string().min(2),
  amount: z.number().positive(),
  paidAmount: z.number().min(0).optional(),
  expenseDate: z.string().optional(),
  dueDate: z.string().optional().default(''),
  paymentMethod: z.string().optional().default('Numerário'),
  notes: z.string().optional().default(''),
});

router.post(
  '/expenses',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'FINANCEIRO']),
  async (req: AuthRequest, res) => {
    try {
      const parsed = expenseSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Dados de despesa inválidos.' });
      const data = parsed.data;
      const amount = round2(data.amount);
      const paidAmount = round2(
        Math.min(amount, data.paidAmount !== undefined ? data.paidAmount : amount)
      );
      const status =
        paidAmount >= amount ? 'PAGA' : paidAmount > 0 ? 'PARCIAL' : 'PENDENTE';
      const code = await nextSequentialCode('expenses', 'DESP', true);

      const created = await db.transaction(async (tx) => {
        const openReg = await tx
          .select()
          .from(cashRegisters)
          .where(eq(cashRegisters.status, 'ABERTO'))
          .limit(1);
        const cashRegisterId = openReg[0]?.id ?? null;

        const [exp] = await tx
          .insert(expenses)
          .values({
            code,
            categoryId: data.categoryId,
            supplierId: data.supplierId ?? null,
            description: data.description.trim(),
            amount,
            paidAmount,
            expenseDate: data.expenseDate || todayMaputo(),
            dueDate: data.dueDate,
            paymentMethod: data.paymentMethod,
            status,
            notes: data.notes,
            cashRegisterId,
            createdBy: req.profile?.id,
          })
          .returning();

        if (cashRegisterId && paidAmount > 0 && data.paymentMethod === 'Numerário') {
          await tx.insert(cashMovements).values({
            cashRegisterId,
            type: 'SAIDA',
            category: 'Despesa',
            description: `${exp.code} - ${exp.description}`,
            amount: paidAmount,
            method: data.paymentMethod,
            referenceType: 'EXPENSE',
            referenceId: exp.id,
            createdBy: req.profile?.id,
          });
        }

        return exp;
      });

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'CREATE_EXPENSE',
        entityType: 'EXPENSE',
        entityId: created.id,
        details: `${created.code} - ${created.description} (${amount} MZN)`,
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('Erro ao registar despesa:', error);
      res.status(500).json({ error: 'Falha ao registar despesa.' });
    }
  }
);

router.patch(
  '/expenses/:id/pay',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'FINANCEIRO']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const amount = round2(Number(req.body?.amount || 0));
      const method = String(req.body?.method || 'Numerário');
      if (amount <= 0) return res.status(400).json({ error: 'Valor inválido.' });

      const updated = await db.transaction(async (tx) => {
        const [exp] = await tx.select().from(expenses).where(eq(expenses.id, id)).limit(1);
        if (!exp) throw new Error('NOT_FOUND');
        const pending = round2(exp.amount - exp.paidAmount);
        if (amount > pending + 0.01) throw new Error('EXCEEDS_PENDING');

        const newPaid = round2(exp.paidAmount + amount);
        const status = newPaid >= exp.amount ? 'PAGA' : 'PARCIAL';

        const openReg = await tx
          .select()
          .from(cashRegisters)
          .where(eq(cashRegisters.status, 'ABERTO'))
          .limit(1);
        const cashRegisterId = openReg[0]?.id ?? null;

        if (cashRegisterId && method === 'Numerário') {
          await tx.insert(cashMovements).values({
            cashRegisterId,
            type: 'SAIDA',
            category: 'Liquidação de Despesa',
            description: `${exp.code} - ${exp.description}`,
            amount,
            method,
            referenceType: 'EXPENSE',
            referenceId: exp.id,
            createdBy: req.profile?.id,
          });
        }

        const [row] = await tx
          .update(expenses)
          .set({ paidAmount: newPaid, status })
          .where(eq(expenses.id, id))
          .returning();

        return row;
      });

      res.json(updated);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '';
      if (msg === 'NOT_FOUND') return res.status(404).json({ error: 'Despesa não encontrada.' });
      if (msg === 'EXCEEDS_PENDING')
        return res.status(400).json({ error: 'Valor excede o saldo pendente da despesa.' });
      console.error('Erro ao liquidar despesa:', error);
      res.status(500).json({ error: 'Falha ao liquidar despesa.' });
    }
  }
);

export default router;
