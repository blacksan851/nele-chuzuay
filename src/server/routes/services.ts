import { Router } from 'express';
import { and, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  orderItems,
  products,
  quotationItems,
  serviceCategories,
  serviceRecipes,
  services,
} from '../../db/schema.ts';
import { type AuthRequest, requireRole } from '../../middleware/auth.ts';
import { logAudit, nextSequentialCode, round2 } from '../utils.ts';

const router = Router();

router.get('/', async (_req, res) => {
  try {
    const [categories, allServices, recipes, allProducts] = await Promise.all([
      db.select().from(serviceCategories).orderBy(serviceCategories.name),
      db.select().from(services).orderBy(services.name),
      db.select().from(serviceRecipes),
      db.select().from(products),
    ]);

    const catMap = new Map(categories.map((c) => [c.id, c]));
    const prodMap = new Map(allProducts.map((p) => [p.id, p]));

    const enriched = allServices.map((s) => ({
      ...s,
      categoryName: catMap.get(s.categoryId)?.name || '',
      productionArea: catMap.get(s.categoryId)?.productionArea || 'Impressão digital',
      recipes: recipes
        .filter((r) => r.serviceId === s.id)
        .map((r) => ({
          ...r,
          productName: prodMap.get(r.productId)?.name || '',
          productSku: prodMap.get(r.productId)?.sku || '',
          productUnit: prodMap.get(r.productId)?.unit || '',
          productCost: prodMap.get(r.productId)?.avgCost || 0,
        })),
    }));

    res.json({ categories, services: enriched });
  } catch (error) {
    console.error('Erro ao listar serviços:', error);
    res.status(500).json({ error: 'Falha ao carregar catálogo de serviços.' });
  }
});

const categorySchema = z.object({
  name: z.string().trim().min(2, 'O nome do tipo de catálogo deve ter pelo menos 2 caracteres.'),
  productionArea: z
    .string()
    .trim()
    .min(2, 'Indique a área de produção associada.')
    .default('Impressão digital'),
  description: z.string().trim().optional().default(''),
});

router.post(
  '/categories',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'COMERCIAL']),
  async (req: AuthRequest, res) => {
    try {
      const parsed = categorySchema.safeParse(req.body);
      if (!parsed.success) {
        return res
          .status(400)
          .json({ error: parsed.error.issues[0]?.message || 'Dados do tipo de catálogo inválidos.' });
      }

      const duplicate = await db
        .select()
        .from(serviceCategories)
        .where(sql`LOWER(${serviceCategories.name}) = LOWER(${parsed.data.name})`);
      if (duplicate.length > 0) {
        return res.status(409).json({ error: 'Já existe um tipo de catálogo com este nome.' });
      }

      const [created] = await db
        .insert(serviceCategories)
        .values({
          name: parsed.data.name,
          productionArea: parsed.data.productionArea,
          description: parsed.data.description,
        })
        .returning();

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'CREATE_SERVICE_CATEGORY',
        entityType: 'SERVICE_CATEGORY',
        entityId: created.id,
        details: `${created.name} (${created.productionArea})`,
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('Erro ao criar tipo de catálogo:', error);
      res.status(500).json({ error: 'Falha ao criar tipo de catálogo.' });
    }
  }
);

router.put(
  '/categories/:id',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'COMERCIAL']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const parsed = categorySchema.safeParse(req.body);
      if (!parsed.success || Number.isNaN(id)) {
        return res
          .status(400)
          .json({ error: parsed.success ? 'ID inválido.' : parsed.error.issues[0]?.message || 'Dados inválidos.' });
      }

      const duplicate = await db
        .select()
        .from(serviceCategories)
        .where(
          and(
            sql`LOWER(${serviceCategories.name}) = LOWER(${parsed.data.name})`,
            ne(serviceCategories.id, id)
          )
        );
      if (duplicate.length > 0) {
        return res.status(409).json({ error: 'Já existe outro tipo de catálogo com este nome.' });
      }

      const [updated] = await db
        .update(serviceCategories)
        .set({
          name: parsed.data.name,
          productionArea: parsed.data.productionArea,
          description: parsed.data.description,
        })
        .where(eq(serviceCategories.id, id))
        .returning();

      if (!updated) {
        return res.status(404).json({ error: 'Tipo de catálogo não encontrado.' });
      }

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'UPDATE_SERVICE_CATEGORY',
        entityType: 'SERVICE_CATEGORY',
        entityId: updated.id,
        details: `${updated.name} (${updated.productionArea})`,
      });

      res.json(updated);
    } catch (error) {
      console.error('Erro ao actualizar tipo de catálogo:', error);
      res.status(500).json({ error: 'Falha ao actualizar tipo de catálogo.' });
    }
  }
);

router.delete(
  '/categories/:id',
  requireRole(['ADMINISTRADOR', 'GERENTE']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (Number.isNaN(id)) {
        return res.status(400).json({ error: 'ID inválido.' });
      }

      const linkedServices = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(services)
        .where(eq(services.categoryId, id));

      if ((linkedServices[0]?.count ?? 0) > 0) {
        return res.status(400).json({
          error:
            'Este tipo de catálogo possui serviços associados. Altere a categoria dos serviços antes de o eliminar.',
        });
      }

      const [deleted] = await db
        .delete(serviceCategories)
        .where(eq(serviceCategories.id, id))
        .returning();

      if (!deleted) {
        return res.status(404).json({ error: 'Tipo de catálogo não encontrado.' });
      }

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'DELETE_SERVICE_CATEGORY',
        entityType: 'SERVICE_CATEGORY',
        entityId: deleted.id,
        details: deleted.name,
      });

      res.json({ ok: true });
    } catch (error) {
      console.error('Erro ao eliminar tipo de catálogo:', error);
      res.status(500).json({ error: 'Falha ao eliminar tipo de catálogo.' });
    }
  }
);

const serviceSchema = z.object({
  categoryId: z.number().int().positive(),
  name: z.string().trim().min(2),
  description: z.string().trim().optional().default(''),
  unit: z.string().trim().min(1),
  basePrice: z.number().min(0),
  resellerPrice: z.number().min(0).default(0),
  defaultDesignFee: z.number().min(0).default(500),
  active: z.boolean().optional().default(true),
});

router.post(
  '/',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'COMERCIAL']),
  async (req: AuthRequest, res) => {
    try {
      const parsed = serviceSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados de serviço inválidos.' });
      }

      const [categoryExists] = await db
        .select()
        .from(serviceCategories)
        .where(eq(serviceCategories.id, parsed.data.categoryId));
      if (!categoryExists) {
        return res.status(400).json({ error: 'Tipo de catálogo seleccionado não existe.' });
      }

      const code = await nextSequentialCode('services', 'SRV', false);
      const [created] = await db
        .insert(services)
        .values({
          code,
          categoryId: parsed.data.categoryId,
          name: parsed.data.name,
          description: parsed.data.description,
          unit: parsed.data.unit,
          basePrice: round2(parsed.data.basePrice),
          resellerPrice: round2(parsed.data.resellerPrice),
          defaultDesignFee: round2(parsed.data.defaultDesignFee),
          active: parsed.data.active,
        })
        .returning();

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'CREATE_SERVICE',
        entityType: 'SERVICE',
        entityId: created.id,
        details: `${created.code} - ${created.name} (${created.basePrice}/${created.resellerPrice})`,
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('Erro ao criar serviço:', error);
      res.status(500).json({ error: 'Falha ao registar serviço.' });
    }
  }
);

router.put(
  '/:id',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'COMERCIAL']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const parsed = serviceSchema.safeParse(req.body);
      if (!parsed.success || Number.isNaN(id)) {
        return res.status(400).json({ error: 'Dados de serviço inválidos.' });
      }

      const [categoryExists] = await db
        .select()
        .from(serviceCategories)
        .where(eq(serviceCategories.id, parsed.data.categoryId));
      if (!categoryExists) {
        return res.status(400).json({ error: 'Tipo de catálogo seleccionado não existe.' });
      }

      const [updated] = await db
        .update(services)
        .set({
          categoryId: parsed.data.categoryId,
          name: parsed.data.name,
          description: parsed.data.description,
          unit: parsed.data.unit,
          basePrice: round2(parsed.data.basePrice),
          resellerPrice: round2(parsed.data.resellerPrice),
          defaultDesignFee: round2(parsed.data.defaultDesignFee),
          active: parsed.data.active,
          updatedAt: new Date(),
        })
        .where(eq(services.id, id))
        .returning();

      if (!updated) return res.status(404).json({ error: 'Serviço não encontrado.' });

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'UPDATE_SERVICE',
        entityType: 'SERVICE',
        entityId: updated.id,
        details: `${updated.code} - ${updated.name} (Cliente: ${updated.basePrice}, Revendedor: ${updated.resellerPrice})`,
      });

      res.json(updated);
    } catch (error) {
      console.error('Erro ao actualizar serviço:', error);
      res.status(500).json({ error: 'Falha ao actualizar serviço.' });
    }
  }
);

router.patch(
  '/:id/toggle',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'COMERCIAL']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (Number.isNaN(id)) {
        return res.status(400).json({ error: 'ID de serviço inválido.' });
      }

      const [existing] = await db.select().from(services).where(eq(services.id, id));
      if (!existing) {
        return res.status(404).json({ error: 'Serviço não encontrado.' });
      }

      const [updated] = await db
        .update(services)
        .set({ active: !existing.active, updatedAt: new Date() })
        .where(eq(services.id, id))
        .returning();

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: updated.active ? 'ACTIVATE_SERVICE' : 'DEACTIVATE_SERVICE',
        entityType: 'SERVICE',
        entityId: updated.id,
        details: `${updated.code} - ${updated.name}`,
      });

      res.json(updated);
    } catch (error) {
      console.error('Erro ao alterar estado do serviço:', error);
      res.status(500).json({ error: 'Falha ao alterar estado do serviço.' });
    }
  }
);

router.delete(
  '/:id',
  requireRole(['ADMINISTRADOR', 'GERENTE']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (Number.isNaN(id)) {
        return res.status(400).json({ error: 'ID de serviço inválido.' });
      }

      const [orderRefs, quoteRefs] = await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(orderItems)
          .where(eq(orderItems.serviceId, id)),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(quotationItems)
          .where(eq(quotationItems.serviceId, id)),
      ]);

      if ((orderRefs[0]?.count ?? 0) > 0 || (quoteRefs[0]?.count ?? 0) > 0) {
        const [archived] = await db
          .update(services)
          .set({ active: false, updatedAt: new Date() })
          .where(eq(services.id, id))
          .returning();
        if (!archived) return res.status(404).json({ error: 'Serviço não encontrado.' });

        await logAudit({
          userId: req.profile?.id,
          userEmail: req.profile?.email,
          action: 'DEACTIVATE_SERVICE',
          entityType: 'SERVICE',
          entityId: archived.id,
          details: `${archived.code} - ${archived.name} (desactivado por histórico comercial)`,
        });

        return res.json({
          ok: true,
          archived: true,
          message: 'Serviço possui vendas/orçamentos anteriores e foi desactivado do catálogo.',
        });
      }

      const [deleted] = await db.delete(services).where(eq(services.id, id)).returning();
      if (!deleted) {
        return res.status(404).json({ error: 'Serviço não encontrado.' });
      }

      await logAudit({
        userId: req.profile?.id,
        userEmail: req.profile?.email,
        action: 'DELETE_SERVICE',
        entityType: 'SERVICE',
        entityId: deleted.id,
        details: `${deleted.code} - ${deleted.name}`,
      });

      res.json({ ok: true, archived: false });
    } catch (error) {
      console.error('Erro ao eliminar serviço:', error);
      res.status(500).json({ error: 'Falha ao eliminar serviço.' });
    }
  }
);

const recipesSchema = z.object({
  items: z.array(
    z.object({
      productId: z.number().int().positive(),
      quantityPerUnit: z.number().positive(),
      wastePercent: z.number().min(0).max(100).default(5),
    })
  ),
});

router.post(
  '/:id/recipes',
  requireRole(['ADMINISTRADOR', 'GERENTE', 'PRODUCAO']),
  async (req: AuthRequest, res) => {
    try {
      const serviceId = Number(req.params.id);
      const parsed = recipesSchema.safeParse(req.body);
      if (!parsed.success || Number.isNaN(serviceId)) {
        return res.status(400).json({ error: 'Ficha técnica inválida.' });
      }

      await db.transaction(async (tx) => {
        await tx.delete(serviceRecipes).where(eq(serviceRecipes.serviceId, serviceId));
        if (parsed.data.items.length > 0) {
          await tx.insert(serviceRecipes).values(
            parsed.data.items.map((item) => ({
              serviceId,
              productId: item.productId,
              quantityPerUnit: item.quantityPerUnit,
              wastePercent: item.wastePercent,
            }))
          );
        }
      });

      res.json({ ok: true });
    } catch (error) {
      console.error('Erro ao guardar ficha técnica:', error);
      res.status(500).json({ error: 'Falha ao guardar ficha técnica do serviço.' });
    }
  }
);

export default router;
