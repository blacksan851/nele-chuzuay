import crypto from 'crypto';
import { Router } from 'express';
import { and, desc, eq, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  auditLogs,
  companySettings,
  customers,
  expenses,
  notifications,
  orderItems,
  orders,
  payments,
  productionMaterials,
  products,
  profiles,
  purchases,
  services,
  userRoles,
} from '../../db/schema.ts';
import { type AuthRequest, requireRole } from '../../middleware/auth.ts';
import { hashPassword } from '../authCrypto.ts';
import { logAudit, round2 } from '../utils.ts';

const router = Router();

const ROLES = [
  'ADMINISTRADOR',
  'GERENTE',
  'COMERCIAL',
  'DESIGNER',
  'PRODUCAO',
  'FINANCEIRO',
  'ARMAZEM',
] as const;

router.get('/me', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const unreadOnly = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(
        sql`${notifications.isRead} = false AND (${notifications.userId} = ${profile.id} OR ${notifications.targetRole} = ${profile.role} OR ${notifications.targetRole} = '')`
      );

    res.json({
      profile,
      unreadNotifications: unreadOnly[0]?.count ?? 0,
    });
  } catch (error) {
    console.error('Erro em /api/me:', error);
    res.status(500).json({ error: 'Falha ao carregar perfil do utilizador.' });
  }
});

router.get('/company', async (_req: AuthRequest, res) => {
  try {
    const rows = await db.select().from(companySettings).limit(1);
    res.json(rows[0] || null);
  } catch (error) {
    console.error('Erro ao obter configurações da empresa:', error);
    res.status(500).json({ error: 'Falha ao obter dados da empresa.' });
  }
});

const companySchema = z.object({
  name: z.string().min(2),
  shortName: z.string().min(2),
  nuit: z.string().optional().default(''),
  phone: z.string().optional().default(''),
  whatsapp: z.string().optional().default(''),
  email: z.string().optional().default(''),
  address: z.string().optional().default(''),
  city: z.string().optional().default('Maputo'),
  paymentTermsDefault: z.string().optional().default(''),
  defaultDesignFee: z.number().min(0).optional().default(500),
});

router.put('/company', requireRole(['ADMINISTRADOR']), async (req: AuthRequest, res) => {
  try {
    const parsed = companySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Dados da empresa inválidos.' });
    }
    const payload = {
      ...parsed.data,
      defaultDesignFee: round2(parsed.data.defaultDesignFee),
    };
    const existing = await db.select().from(companySettings).limit(1);
    let result;
    if (existing.length > 0) {
      result = await db
        .update(companySettings)
        .set({ ...payload, updatedAt: new Date() })
        .where(eq(companySettings.id, existing[0].id))
        .returning();
    } else {
      result = await db.insert(companySettings).values(payload).returning();
    }
    await logAudit({
      userId: req.profile?.id,
      userEmail: req.profile?.email,
      action: 'UPDATE_COMPANY_SETTINGS',
      entityType: 'COMPANY',
      entityId: result[0].id,
      details: 'Dados empresariais actualizados',
    });
    res.json(result[0]);
  } catch (error) {
    console.error('Erro ao actualizar empresa:', error);
    res.status(500).json({ error: 'Falha ao guardar configurações da empresa.' });
  }
});

const STAFF_ROLES = [
  'GERENTE',
  'COMERCIAL',
  'DESIGNER',
  'PRODUCAO',
  'FINANCEIRO',
  'ARMAZEM',
] as const;

function serializeStaff(r: typeof profiles.$inferSelect) {
  return {
    id: r.id,
    email: r.email,
    fullName: r.fullName,
    phone: r.phone || '',
    role: r.role,
    isActive: r.isActive,
    invitedBy: r.invitedBy || '',
    hasPassword: Boolean(r.passwordHash),
    createdAt: r.createdAt,
  };
}

router.get('/staff', requireRole(['ADMINISTRADOR', 'GERENTE']), async (_req, res) => {
  try {
    const rows = await db.select().from(profiles).orderBy(profiles.fullName);
    res.json(rows.map(serializeStaff));
  } catch (error) {
    console.error('Erro ao listar funcionários:', error);
    res.status(500).json({ error: 'Falha ao carregar funcionários.' });
  }
});

const createStaffSchema = z.object({
  email: z.string().trim().email('Email inválido.'),
  fullName: z.string().trim().min(2, 'Nome completo deve ter pelo menos 2 caracteres.'),
  phone: z.string().trim().optional().default(''),
  role: z.enum(ROLES),
  password: z.string().min(6, 'A palavra-passe inicial deve ter pelo menos 6 caracteres.'),
});

const createStaffHandler = async (req: AuthRequest, res: any) => {
  try {
    const parsed = createStaffSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Dados do colaborador inválidos.',
      });
    }

    if (parsed.data.role === 'ADMINISTRADOR') {
      return res.status(400).json({
        error:
          'O sistema permite apenas um único Administrador. Seleccione uma função operacional para o colaborador.',
      });
    }

    const email = parsed.data.email.toLowerCase();
    const existing = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(sql`LOWER(${profiles.email}) = LOWER(${email})`)
      .limit(1);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'Já existe um utilizador registado com este email.' });
    }

    const phoneClean = (parsed.data.phone || '').trim();
    const phoneDigits = phoneClean.replace(/\D/g, '');
    if (phoneDigits.length >= 6) {
      const existingPhone = await db
        .select({ id: profiles.id })
        .from(profiles)
        .where(
          sql`COALESCE(${profiles.phone}, '') <> '' AND regexp_replace(${profiles.phone}, '[^0-9]', '', 'g') = ${phoneDigits}`
        )
        .limit(1);
      if (existingPhone.length > 0) {
        return res.status(409).json({
          error: 'Já existe outro utilizador com este número de telefone.',
        });
      }
    }

    const passwordHash = await hashPassword(parsed.data.password);

    const [created] = await db
      .insert(profiles)
      .values({
        uid: `staff:${crypto.randomUUID()}`,
        email,
        fullName: parsed.data.fullName.trim(),
        phone: phoneClean,
        passwordHash,
        role: parsed.data.role,
        isActive: true,
        invitedBy: req.profile?.email || '',
      })
      .returning();

    await db.insert(userRoles).values({
      userId: created.id,
      role: parsed.data.role,
      assignedBy: req.profile?.email || '',
    });

    await logAudit({
      userId: req.profile?.id,
      userEmail: req.profile?.email,
      action: 'CREATE_STAFF',
      entityType: 'PROFILE',
      entityId: created.id,
      details: `Colaborador registado: ${email} (${parsed.data.role})`,
    });

    res.status(201).json(serializeStaff(created));
  } catch (error) {
    console.error('Erro ao cadastrar colaborador:', error);
    res.status(500).json({ error: 'Falha ao cadastrar colaborador.' });
  }
};

router.post('/staff', requireRole(['ADMINISTRADOR']), createStaffHandler);
router.post('/staff/invite', requireRole(['ADMINISTRADOR']), createStaffHandler);

const updateStaffSchema = z.object({
  fullName: z.string().trim().min(2).optional(),
  phone: z.string().trim().optional(),
  role: z.enum(ROLES).optional(),
  isActive: z.boolean().optional(),
  password: z.string().optional(),
});

router.patch('/staff/:id', requireRole(['ADMINISTRADOR']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const parsed = updateStaffSchema.safeParse(req.body);
    if (!parsed.success || Number.isNaN(id)) {
      return res.status(400).json({ error: 'Dados de actualização inválidos.' });
    }

    if (id === req.profile?.id && parsed.data.isActive === false) {
      return res.status(400).json({ error: 'Não pode desactivar a sua própria conta.' });
    }
    if (
      id === req.profile?.id &&
      parsed.data.role &&
      parsed.data.role !== req.profile.role
    ) {
      return res.status(400).json({ error: 'Não pode alterar o seu próprio perfil de Administrador.' });
    }
    if (id !== req.profile?.id && parsed.data.role === 'ADMINISTRADOR') {
      return res.status(400).json({
        error: 'O sistema permite apenas um único Administrador.',
      });
    }

    if (parsed.data.password !== undefined && parsed.data.password.trim() !== '') {
      if (parsed.data.password.length < 6) {
        return res.status(400).json({
          error: 'A nova palavra-passe deve ter pelo menos 6 caracteres.',
        });
      }
    }

    if (parsed.data.phone !== undefined) {
      const phoneDigits = parsed.data.phone.replace(/\D/g, '');
      if (phoneDigits.length >= 6) {
        const dupPhone = await db
          .select({ id: profiles.id })
          .from(profiles)
          .where(
            sql`${profiles.id} <> ${id} AND COALESCE(${profiles.phone}, '') <> '' AND regexp_replace(${profiles.phone}, '[^0-9]', '', 'g') = ${phoneDigits}`
          )
          .limit(1);
        if (dupPhone.length > 0) {
          return res.status(409).json({
            error: 'Já existe outro utilizador com este número de telefone.',
          });
        }
      }
    }

    const patch: Partial<typeof profiles.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.fullName !== undefined) patch.fullName = parsed.data.fullName.trim();
    if (parsed.data.phone !== undefined) patch.phone = parsed.data.phone.trim();
    if (parsed.data.role !== undefined && STAFF_ROLES.includes(parsed.data.role as any)) {
      patch.role = parsed.data.role;
    }
    if (parsed.data.isActive !== undefined) patch.isActive = parsed.data.isActive;
    if (parsed.data.password !== undefined && parsed.data.password.trim() !== '') {
      patch.passwordHash = await hashPassword(parsed.data.password);
    }

    const [updated] = await db
      .update(profiles)
      .set(patch)
      .where(eq(profiles.id, id))
      .returning();

    if (!updated) {
      return res.status(404).json({ error: 'Colaborador não encontrado.' });
    }

    if (patch.role) {
      await db.insert(userRoles).values({
        userId: updated.id,
        role: patch.role,
        assignedBy: req.profile?.email || '',
      });
    }

    await logAudit({
      userId: req.profile?.id,
      userEmail: req.profile?.email,
      action: 'UPDATE_STAFF',
      entityType: 'PROFILE',
      entityId: updated.id,
      details: `Perfil actualizado: ${updated.email} (${updated.role}, activo=${updated.isActive}${
        patch.passwordHash ? ', senha redefinida' : ''
      })`,
    });

    res.json(serializeStaff(updated));
  } catch (error) {
    console.error('Erro ao actualizar colaborador:', error);
    res.status(500).json({ error: 'Falha ao actualizar colaborador.' });
  }
});

router.delete('/staff/:id', requireRole(['ADMINISTRADOR']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }
    if (id === req.profile?.id) {
      return res.status(400).json({ error: 'Não pode eliminar a sua própria conta.' });
    }

    const [target] = await db.select().from(profiles).where(eq(profiles.id, id)).limit(1);
    if (!target) {
      return res.status(404).json({ error: 'Colaborador não encontrado.' });
    }
    if (target.role === 'ADMINISTRADOR') {
      return res.status(400).json({ error: 'Não é possível eliminar o Administrador principal.' });
    }

    await db.delete(profiles).where(and(eq(profiles.id, id), ne(profiles.role, 'ADMINISTRADOR')));

    await logAudit({
      userId: req.profile?.id,
      userEmail: req.profile?.email,
      action: 'DELETE_STAFF',
      entityType: 'PROFILE',
      entityId: id,
      details: `Colaborador removido: ${target.email}`,
    });

    res.json({ ok: true });
  } catch (error) {
    console.error('Erro ao remover colaborador:', error);
    res.status(409).json({
      error: 'Não foi possível eliminar este utilizador porque já possui operações registadas. Desactive a conta.',
    });
  }
});

router.get('/notifications', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const rows = await db
      .select()
      .from(notifications)
      .where(
        or(
          eq(notifications.userId, profile.id),
          eq(notifications.targetRole, profile.role),
          eq(notifications.targetRole, '')
        )
      )
      .orderBy(desc(notifications.createdAt))
      .limit(50);
    res.json(rows);
  } catch (error) {
    console.error('Erro ao carregar notificações:', error);
    res.status(500).json({ error: 'Falha ao carregar notificações.' });
  }
});

router.patch('/notifications/:id/read', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [updated] = await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.id, id))
      .returning();
    res.json(updated || null);
  } catch (error) {
    console.error('Erro ao marcar notificação como lida:', error);
    res.status(500).json({ error: 'Falha ao actualizar notificação.' });
  }
});

router.post('/notifications/read-all', async (_req: AuthRequest, res) => {
  try {
    await db.update(notifications).set({ isRead: true }).where(eq(notifications.isRead, false));
    res.json({ ok: true });
  } catch (error) {
    console.error('Erro ao marcar todas as notificações como lidas:', error);
    res.status(500).json({ error: 'Falha ao actualizar notificações.' });
  }
});

router.get('/audit-logs', requireRole(['ADMINISTRADOR', 'GERENTE']), async (_req, res) => {
  try {
    const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(200);
    res.json(rows);
  } catch (error) {
    console.error('Erro ao obter logs de auditoria:', error);
    res.status(500).json({ error: 'Falha ao carregar auditoria.' });
  }
});

router.get('/search', async (req: AuthRequest, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    if (!q) {
      return res.json({ customers: [], orders: [], products: [], services: [] });
    }
    const like = `%${q}%`;
    const [custs, ords, prods, servs] = await Promise.all([
      db
        .select()
        .from(customers)
        .where(sql`LOWER(${customers.name}) LIKE ${like} OR LOWER(${customers.company}) LIKE ${like} OR LOWER(${customers.code}) LIKE ${like}`)
        .limit(5),
      db
        .select()
        .from(orders)
        .where(sql`LOWER(${orders.code}) LIKE ${like} OR LOWER(${orders.title}) LIKE ${like}`)
        .limit(5),
      db
        .select()
        .from(products)
        .where(sql`LOWER(${products.name}) LIKE ${like} OR LOWER(${products.sku}) LIKE ${like}`)
        .limit(5),
      db
        .select()
        .from(services)
        .where(sql`LOWER(${services.name}) LIKE ${like} OR LOWER(${services.code}) LIKE ${like}`)
        .limit(5),
    ]);
    res.json({ customers: custs, orders: ords, products: prods, services: servs });
  } catch (error) {
    console.error('Erro na pesquisa global:', error);
    res.status(500).json({ error: 'Falha na pesquisa global.' });
  }
});

router.get(
  '/reports/:type',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'FINANCEIRO', 'COMERCIAL', 'ARMAZEM']),
  async (req: AuthRequest, res) => {
    try {
      const type = req.params.type;
      const from = String(req.query.from || '2000-01-01');
      const to = String(req.query.to || '2099-12-31');

      if (type === 'sales_daily') {
        const result = await db.execute(sql`
          SELECT entry_date AS data,
                 COUNT(*)::int AS total_encomendas,
                 COALESCE(SUM(total_amount), 0) AS total_facturado,
                 COALESCE(SUM(paid_amount), 0) AS total_recebido
          FROM orders
          WHERE status <> 'Cancelado' AND entry_date BETWEEN ${from} AND ${to}
          GROUP BY entry_date
          ORDER BY entry_date DESC
        `);
        return res.json(result.rows);
      }

      if (type === 'sales_monthly') {
        const result = await db.execute(sql`
          SELECT SUBSTRING(entry_date, 1, 7) AS mes,
                 COUNT(*)::int AS total_encomendas,
                 COALESCE(SUM(total_amount), 0) AS total_facturado,
                 COALESCE(SUM(paid_amount), 0) AS total_recebido
          FROM orders
          WHERE status <> 'Cancelado' AND entry_date BETWEEN ${from} AND ${to}
          GROUP BY SUBSTRING(entry_date, 1, 7)
          ORDER BY mes DESC
        `);
        return res.json(result.rows);
      }

      if (type === 'order_profit') {
        const result = await db.execute(sql`
          SELECT o.code AS codigo,
                 c.name AS cliente,
                 o.title AS servico,
                 o.entry_date AS data_entrada,
                 o.status AS estado,
                 o.total_amount AS valor_venda,
                 o.paid_amount AS valor_pago,
                 o.production_cost AS custo_producao,
                 (o.total_amount - o.production_cost) AS lucro_bruto,
                 CASE WHEN o.total_amount > 0 THEN ROUND(((o.total_amount - o.production_cost) / o.total_amount * 100)::numeric, 1) ELSE 0 END AS margem_pct
          FROM orders o
          JOIN customers c ON c.id = o.customer_id
          WHERE o.status <> 'Cancelado' AND o.entry_date BETWEEN ${from} AND ${to}
          ORDER BY o.id DESC
        `);
        return res.json(result.rows);
      }

      if (type === 'expenses') {
        const result = await db.execute(sql`
          SELECT e.code AS codigo,
                 ec.name AS categoria,
                 e.description AS descricao,
                 e.expense_date AS data,
                 e.amount AS valor,
                 e.paid_amount AS valor_pago,
                 e.status AS estado
          FROM expenses e
          JOIN expense_categories ec ON ec.id = e.category_id
          WHERE e.expense_date BETWEEN ${from} AND ${to}
          ORDER BY e.expense_date DESC
        `);
        return res.json(result.rows);
      }

      if (type === 'customer_debts') {
        const result = await db.execute(sql`
          SELECT c.code AS codigo,
                 c.name AS cliente,
                 c.company AS empresa,
                 c.phone AS telefone,
                 COUNT(o.id)::int AS encomendas_em_divida,
                 COALESCE(SUM(o.total_amount), 0) AS total_facturado,
                 COALESCE(SUM(o.paid_amount), 0) AS total_pago,
                 COALESCE(SUM(o.total_amount - o.paid_amount), 0) AS saldo_em_divida
          FROM customers c
          JOIN orders o ON o.customer_id = c.id
          WHERE o.status <> 'Cancelado' AND (o.total_amount - o.paid_amount) > 0.01
          GROUP BY c.id, c.code, c.name, c.company, c.phone
          ORDER BY saldo_em_divida DESC
        `);
        return res.json(result.rows);
      }

      if (type === 'purchases') {
        const result = await db.execute(sql`
          SELECT p.code AS codigo,
                 s.name AS fornecedor,
                 p.purchase_date AS data,
                 p.invoice_number AS factura,
                 p.status AS estado,
                 p.total_amount AS total,
                 p.paid_amount AS pago,
                 (p.total_amount - p.paid_amount) AS pendente
          FROM purchases p
          JOIN suppliers s ON s.id = p.supplier_id
          WHERE p.purchase_date BETWEEN ${from} AND ${to}
          ORDER BY p.purchase_date DESC
        `);
        return res.json(result.rows);
      }

      if (type === 'stock_current') {
        const result = await db.execute(sql`
          SELECT pr.sku,
                 pr.name AS material,
                 pc.name AS categoria,
                 pr.unit AS unidade,
                 pr.current_stock AS stock_actual,
                 pr.reserved_stock AS reservado,
                 (pr.current_stock - pr.reserved_stock) AS disponivel,
                 pr.min_stock AS stock_minimo,
                 pr.avg_cost AS custo_medio,
                 (pr.current_stock * pr.avg_cost) AS valor_em_stock
          FROM products pr
          JOIN product_categories pc ON pc.id = pr.category_id
          WHERE pr.archived = false
          ORDER BY pr.name ASC
        `);
        return res.json(result.rows);
      }

      if (type === 'materials_consumed') {
        const result = await db.execute(sql`
          SELECT pr.sku,
                 pr.name AS material,
                 pr.unit AS unidade,
                 COALESCE(SUM(sm.quantity), 0) AS total_consumido,
                 COALESCE(SUM(sm.quantity * sm.unit_cost), 0) AS custo_total
          FROM stock_movements sm
          JOIN products pr ON pr.id = sm.product_id
          WHERE sm.type = 'CONSUMO'
            AND TO_CHAR(sm.created_at, 'YYYY-MM-DD') BETWEEN ${from} AND ${to}
          GROUP BY pr.sku, pr.name, pr.unit
          ORDER BY custo_total DESC
        `);
        return res.json(result.rows);
      }

      if (type === 'top_services') {
        const result = await db.execute(sql`
          SELECT COALESCE(s.name, oi.description) AS servico,
                 COUNT(oi.id)::int AS ocorrencias,
                 COALESCE(SUM(oi.quantity), 0) AS quantidade_total,
                 COALESCE(SUM(oi.total_price), 0) AS receita_total
          FROM order_items oi
          JOIN orders o ON o.id = oi.order_id
          LEFT JOIN services s ON s.id = oi.service_id
          WHERE o.status <> 'Cancelado' AND o.entry_date BETWEEN ${from} AND ${to}
          GROUP BY COALESCE(s.name, oi.description)
          ORDER BY receita_total DESC
        `);
        return res.json(result.rows);
      }

      if (type === 'staff_performance') {
        const result = await db.execute(sql`
          SELECT p.full_name AS funcionario,
                 p.role AS funcao,
                 COUNT(o.id)::int AS encomendas_geridas,
                 COALESCE(SUM(CASE WHEN o.status = 'Entregue' THEN 1 ELSE 0 END), 0)::int AS entregues,
                 COALESCE(SUM(o.total_amount), 0) AS volume_vendas
          FROM profiles p
          LEFT JOIN orders o ON o.responsible_id = p.id AND o.status <> 'Cancelado' AND o.entry_date BETWEEN ${from} AND ${to}
          GROUP BY p.id, p.full_name, p.role
          ORDER BY volume_vendas DESC
        `);
        return res.json(result.rows);
      }

      if (type === 'overdue_orders') {
        const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Maputo' }).format(
          new Date()
        );
        const result = await db.execute(sql`
          SELECT o.code AS codigo,
                 c.name AS cliente,
                 o.title AS titulo,
                 o.entry_date AS data_entrada,
                 o.delivery_deadline AS prazo_entrega,
                 o.status AS estado,
                 o.total_amount AS total,
                 (o.total_amount - o.paid_amount) AS em_divida
          FROM orders o
          JOIN customers c ON c.id = o.customer_id
          WHERE o.status NOT IN ('Entregue', 'Cancelado')
            AND o.delivery_deadline <> ''
            AND o.delivery_deadline < ${today}
          ORDER BY o.delivery_deadline ASC
        `);
        return res.json(result.rows);
      }

      // Silence unused import lint
      void orderItems;
      void payments;
      void productionMaterials;
      void purchases;
      void expenses;
      void services;

      return res.status(400).json({ error: 'Tipo de relatório desconhecido.' });
    } catch (error) {
      console.error('Erro ao gerar relatório:', error);
      res.status(500).json({ error: 'Falha ao gerar relatório.' });
    }
  }
);

export default router;
