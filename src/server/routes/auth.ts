import crypto from 'crypto';
import { Router } from 'express';
import { and, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { profiles, userRoles } from '../../db/schema.ts';
import { type AuthRequest, requireAuth } from '../../middleware/auth.ts';
import { createSessionToken, hashPassword, verifyPassword } from '../authCrypto.ts';
import { logAudit } from '../utils.ts';

const router = Router();

function formatDbConnectionError(error: unknown): string | null {
  const errObj = (error as { cause?: { code?: string; message?: string }; code?: string; message?: string }) || {};
  const code = errObj.cause?.code || errObj.code || '';
  const msg = (errObj.cause?.message || errObj.message || '').toLowerCase();

  if (code === '28P01' || msg.includes('password authentication failed')) {
    return 'Falha de autenticação na base de dados Supabase (palavra-passe ou utilizador inválidos em DATABASE_URL). Verifique o segredo DATABASE_URL em Settings > Secrets (remova os colchetes [ ] caso existam e confirme a senha em Project Settings > Database no Supabase).';
  }
  if (msg.includes('tenant or user not found')) {
    return 'Utilizador/Tenant inválido no Pooler do Supabase em DATABASE_URL. No modo Pooler utilize o utilizador no formato postgres.<id-do-projecto>.';
  }
  if (code === '42P01' || msg.includes('does not exist')) {
    return 'Tabelas ainda não criadas no Supabase. Execute o script supabase/schema.sql no SQL Editor do Supabase.';
  }
  if (
    code === 'ENOTFOUND' ||
    code === 'ECONNREFUSED' ||
    code === 'ETIMEDOUT' ||
    code === 'ENETUNREACH' ||
    code === 'EHOSTUNREACH'
  ) {
    return 'Não foi possível ligar ao servidor PostgreSQL (DATABASE_URL). No Supabase, use a URI do **Session Pooler** (host *.pooler.supabase.com, pois a ligação directa db.*.supabase.co pode usar apenas IPv6).';
  }
  return null;
}

function toSafeProfile(row: typeof profiles.$inferSelect) {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    fullName: row.fullName,
    phone: row.phone || '',
    role: row.role,
    isActive: row.isActive,
  };
}

// Estado público mínimo: informa apenas se o Administrador Único ainda precisa ser configurado
router.get('/status', async (_req, res) => {
  try {
    const existing = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(
        and(
          eq(profiles.role, 'ADMINISTRADOR'),
          sql`COALESCE(${profiles.passwordHash}, '') <> ''`
        )
      )
      .limit(1);

    res.json({
      needsAdminSetup: existing.length === 0,
    });
  } catch (error) {
    console.error('Erro ao verificar estado inicial de autenticação:', error);
    const dbMsg = formatDbConnectionError(error);
    res.status(dbMsg ? 503 : 500).json({
      needsAdminSetup: false,
      error: dbMsg || 'Falha ao verificar configuração inicial.',
    });
  }
});

const setupAdminSchema = z.object({
  fullName: z.string().trim().min(2, 'Informe o nome completo do Administrador.'),
  email: z.string().trim().email('Informe um email válido.'),
  phone: z.string().trim().optional().default(''),
  password: z.string().min(6, 'A palavra-passe deve ter pelo menos 6 caracteres.'),
});

// Registo único e irreversível do Administrador Principal (bloqueado após conclusão)
router.post('/setup-admin', async (req, res) => {
  try {
    const parsed = setupAdminSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Dados inválidos para criar Administrador.',
      });
    }

    const email = parsed.data.email.toLowerCase();
    const passwordHash = await hashPassword(parsed.data.password);

    const adminRow = await db.transaction(async (tx) => {
      const configuredAdmin = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(
          and(
            eq(profiles.role, 'ADMINISTRADOR'),
            sql`COALESCE(${profiles.passwordHash}, '') <> ''`
          )
        )
        .limit(1);

      if (configuredAdmin.length > 0) {
        throw new Error('ADMIN_ALREADY_EXISTS');
      }

      const conflictingNonAdmin = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.email, email), ne(profiles.role, 'ADMINISTRADOR')))
        .limit(1);

      if (conflictingNonAdmin.length > 0) {
        throw new Error('EMAIL_IN_USE');
      }

      // Se existir um registo legado sem password_hash (ex.: pré-configurado antes do login por senha),
      // promove-o para manter estritamente UM único Administrador no sistema.
      const legacyAdmin = await tx
        .select()
        .from(profiles)
        .where(eq(profiles.role, 'ADMINISTRADOR'))
        .limit(1);

      if (legacyAdmin.length > 0) {
        const [updated] = await tx
          .update(profiles)
          .set({
            uid: `admin:${crypto.randomUUID()}`,
            email,
            fullName: parsed.data.fullName,
            phone: parsed.data.phone || '',
            passwordHash,
            isActive: true,
            invitedBy: 'SYSTEM_SETUP',
            updatedAt: new Date(),
          })
          .where(eq(profiles.id, legacyAdmin[0].id))
          .returning();
        return updated;
      }

      const [inserted] = await tx
        .insert(profiles)
        .values({
          uid: `admin:${crypto.randomUUID()}`,
          email,
          fullName: parsed.data.fullName,
          phone: parsed.data.phone || '',
          passwordHash,
          role: 'ADMINISTRADOR',
          isActive: true,
          invitedBy: 'SYSTEM_SETUP',
        })
        .returning();

      await tx.insert(userRoles).values({
        userId: inserted.id,
        role: 'ADMINISTRADOR',
        assignedBy: email,
      });

      return inserted;
    });

    await logAudit({
      userId: adminRow.id,
      userEmail: adminRow.email,
      action: 'SETUP_SINGLE_ADMIN',
      entityType: 'PROFILE',
      entityId: adminRow.id,
      details: 'Administrador único registado no sistema',
    });

    const token = createSessionToken({
      profileId: adminRow.id,
      uid: adminRow.uid,
      role: adminRow.role,
    });

    res.status(201).json({
      token,
      profile: toSafeProfile(adminRow),
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : '';
    if (msg === 'ADMIN_ALREADY_EXISTS') {
      return res.status(409).json({
        error: 'O Administrador único já foi registado. Utilize o ecrã de login.',
      });
    }
    if (msg === 'EMAIL_IN_USE') {
      return res.status(409).json({ error: 'Este email já pertence a outro utilizador.' });
    }
    console.error('Erro ao configurar administrador único:', error);
    const dbMsg = formatDbConnectionError(error);
    res.status(dbMsg ? 503 : 500).json({ error: dbMsg || 'Falha ao registar o Administrador.' });
  }
});

const loginSchema = z.object({
  identifier: z.string().trim().min(2, 'Informe o seu email ou telefone.'),
  password: z.string().min(1, 'Informe a sua palavra-passe.'),
});

router.post('/login', async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Credenciais inválidas.',
      });
    }

    const identifier = parsed.data.identifier.trim();
    const isEmail = identifier.includes('@');
    let userRow: typeof profiles.$inferSelect | undefined;

    if (isEmail) {
      const rows = await db
        .select()
        .from(profiles)
        .where(sql`LOWER(${profiles.email}) = LOWER(${identifier})`)
        .limit(1);
      userRow = rows[0];
    } else {
      const digits = identifier.replace(/\D/g, '');
      const rows =
        digits.length >= 6
          ? await db
              .select()
              .from(profiles)
              .where(
                sql`COALESCE(${profiles.phone}, '') <> '' AND (
                  ${profiles.phone} = ${identifier} OR
                  regexp_replace(${profiles.phone}, '[^0-9]', '', 'g') = ${digits}
                )`
              )
              .limit(2)
          : await db
              .select()
              .from(profiles)
              .where(sql`LOWER(${profiles.email}) = LOWER(${identifier})`)
              .limit(1);

      if (rows.length > 1) {
        return res.status(401).json({
          error: 'Número associado a mais de uma conta. Utilize o seu email para entrar.',
        });
      }
      userRow = rows[0];
    }

    if (!userRow || !userRow.passwordHash) {
      return res.status(401).json({ error: 'Email/telefone ou palavra-passe incorrectos.' });
    }

    if (!userRow.isActive) {
      return res.status(403).json({ error: 'Conta desactivada. Contacte o Administrador.' });
    }

    const valid = await verifyPassword(parsed.data.password, userRow.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Email/telefone ou palavra-passe incorrectos.' });
    }

    await logAudit({
      userId: userRow.id,
      userEmail: userRow.email,
      action: 'LOGIN',
      entityType: 'PROFILE',
      entityId: userRow.id,
      details: `Sessão iniciada (${userRow.role})`,
    });

    const token = createSessionToken({
      profileId: userRow.id,
      uid: userRow.uid,
      role: userRow.role,
    });

    res.json({
      token,
      profile: toSafeProfile(userRow),
    });
  } catch (error) {
    console.error('Erro no login:', error);
    const dbMsg = formatDbConnectionError(error);
    res.status(dbMsg ? 503 : 500).json({ error: dbMsg || 'Falha ao iniciar sessão.' });
  }
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Informe a palavra-passe actual.'),
  newPassword: z.string().min(6, 'A nova palavra-passe deve ter pelo menos 6 caracteres.'),
});

router.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Dados inválidos.',
      });
    }

    const rows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.id, req.profile!.id))
      .limit(1);
    const user = rows[0];
    if (!user) {
      return res.status(404).json({ error: 'Conta não encontrada.' });
    }

    const valid = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Palavra-passe actual incorrecta.' });
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    await db
      .update(profiles)
      .set({ passwordHash: newHash, updatedAt: new Date() })
      .where(eq(profiles.id, user.id));

    await logAudit({
      userId: user.id,
      userEmail: user.email,
      action: 'CHANGE_PASSWORD',
      entityType: 'PROFILE',
      entityId: user.id,
      details: 'Palavra-passe alterada pelo próprio utilizador',
    });

    res.json({ ok: true });
  } catch (error) {
    console.error('Erro ao alterar palavra-passe:', error);
    res.status(500).json({ error: 'Falha ao alterar palavra-passe.' });
  }
});

export default router;
