import { Router } from 'express';
import { desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { customers, orders, payments, quotations } from '../../db/schema.ts';
import { type AuthRequest, requireRole } from '../../middleware/auth.ts';
import { logAudit, nextSequentialCode } from '../utils.ts';

const router = Router();

const customerSchema = z.object({
  name: z.string().min(2, 'Nome é obrigatório'),
  company: z.string().optional().default(''),
  phone: z.string().min(4, 'Telefone é obrigatório'),
  whatsapp: z.string().optional().default(''),
  email: z.string().optional().default(''),
  address: z.string().optional().default(''),
  nuit: z.string().optional().default(''),
  customerType: z.enum(['CLIENTE_FINAL', 'REVENDEDOR']).default('CLIENTE_FINAL'),
  notes: z.string().optional().default(''),
});

router.get('/', async (req: AuthRequest, res) => {
  try {
    const includeArchived = req.query.archived === 'true';
    const search = String(req.query.q || '').trim().toLowerCase();

    const rows = await db.execute(sql`
      SELECT c.*,
        COALESCE((SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id AND o.status <> 'Cancelado'), 0)::int AS order_count,
        COALESCE((SELECT SUM(o.total_amount) FROM orders o WHERE o.customer_id = c.id AND o.status <> 'Cancelado'), 0) AS total_billed,
        COALESCE((SELECT SUM(o.paid_amount) FROM orders o WHERE o.customer_id = c.id AND o.status <> 'Cancelado'), 0) AS total_paid,
        COALESCE((SELECT SUM(o.total_amount - o.paid_amount) FROM orders o WHERE o.customer_id = c.id AND o.status <> 'Cancelado'), 0) AS total_debt
      FROM customers c
      WHERE (${includeArchived} OR c.archived = false)
      ORDER BY c.id DESC
    `);

    const filtered = search
      ? rows.rows.filter((r: Record<string, unknown>) =>
          `${r.code} ${r.name} ${r.company} ${r.phone} ${r.nuit}`.toLowerCase().includes(search)
        )
      : rows.rows;

    res.json(filtered);
  } catch (error) {
    console.error('Erro ao listar clientes:', error);
    res.status(500).json({ error: 'Falha ao carregar clientes.' });
  }
});

router.get('/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ error: 'ID inválido.' });

    const [customer] = await db.select().from(customers).where(eq(customers.id, id)).limit(1);
    if (!customer) return res.status(404).json({ error: 'Cliente não encontrado.' });

    const [custOrders, custQuotations, custPayments] = await Promise.all([
      db.select().from(orders).where(eq(orders.customerId, id)).orderBy(desc(orders.id)),
      db.select().from(quotations).where(eq(quotations.customerId, id)).orderBy(desc(quotations.id)),
      db.select().from(payments).where(eq(payments.customerId, id)).orderBy(desc(payments.id)),
    ]);

    const activeOrders = custOrders.filter((o) => o.status !== 'Cancelado');
    const totalBilled = activeOrders.reduce((acc, o) => acc + o.totalAmount, 0);
    const totalPaid = activeOrders.reduce((acc, o) => acc + o.paidAmount, 0);

    res.json({
      customer,
      orders: custOrders,
      quotations: custQuotations,
      payments: custPayments,
      summary: {
        totalBilled,
        totalPaid,
        totalDebt: Math.max(0, totalBilled - totalPaid),
        orderCount: activeOrders.length,
      },
    });
  } catch (error) {
    console.error('Erro ao obter detalhe do cliente:', error);
    res.status(500).json({ error: 'Falha ao obter detalhe do cliente.' });
  }
});

router.post(
  '/',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'COMERCIAL']),
  async (req: AuthRequest, res) => {
    try {
      const parsed = customerSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
      }
      const code = await nextSequentialCode('customers', 'CLI', false);
      const [created] = await db
        .insert(customers)
        .values({
          code,
          name: parsed.data.name.trim(),
          company: parsed.data.company.trim(),
          phone: parsed.data.phone.trim(),
          whatsapp: (parsed.data.whatsapp || parsed.data.phone).trim(),
          email: parsed.data.email.trim(),
          address: parsed.data.address.trim(),
          nuit: parsed.data.nuit.trim(),
          customerType: parsed.data.customerType,
          notes: parsed.data.notes.trim(),
        })
        .returning();

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'CREATE_CUSTOMER',
        entityType: 'CUSTOMER',
        entityId: created.id,
        details: `${created.code} - ${created.name} (${created.customerType})`,
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('Erro ao criar cliente:', error);
      res.status(500).json({ error: 'Falha ao registar cliente.' });
    }
  }
);

router.put(
  '/:id',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'COMERCIAL']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const parsed = customerSchema.safeParse(req.body);
      if (!parsed.success || Number.isNaN(id)) {
        return res.status(400).json({ error: 'Dados inválidos.' });
      }

      const [updated] = await db
        .update(customers)
        .set({
          name: parsed.data.name.trim(),
          company: parsed.data.company.trim(),
          phone: parsed.data.phone.trim(),
          whatsapp: (parsed.data.whatsapp || parsed.data.phone).trim(),
          email: parsed.data.email.trim(),
          address: parsed.data.address.trim(),
          nuit: parsed.data.nuit.trim(),
          customerType: parsed.data.customerType,
          notes: parsed.data.notes.trim(),
          updatedAt: new Date(),
        })
        .where(eq(customers.id, id))
        .returning();

      if (!updated) return res.status(404).json({ error: 'Cliente não encontrado.' });

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'UPDATE_CUSTOMER',
        entityType: 'CUSTOMER',
        entityId: updated.id,
        details: `${updated.code} - ${updated.name} (${updated.customerType})`,
      });

      res.json(updated);
    } catch (error) {
      console.error('Erro ao actualizar cliente:', error);
      res.status(500).json({ error: 'Falha ao actualizar cliente.' });
    }
  }
);

router.patch(
  '/:id/archive',
  requireRole(['ADMINISTRADOR', 'GERENTE']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const archived = Boolean(req.body?.archived);
      const [updated] = await db
        .update(customers)
        .set({ archived, updatedAt: new Date() })
        .where(eq(customers.id, id))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Cliente não encontrado.' });
      res.json(updated);
    } catch (error) {
      console.error('Erro ao arquivar cliente:', error);
      res.status(500).json({ error: 'Falha ao arquivar cliente.' });
    }
  }
);

export default router;
