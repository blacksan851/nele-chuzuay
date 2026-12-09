import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { auditLogs, profiles, userRoles } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';

export type AppRole =
  | 'ADMINISTRADOR'
  | 'GERENTE'
  | 'COMERCIAL'
  | 'DESIGNER'
  | 'PRODUCAO'
  | 'FINANCEIRO'
  | 'ARMAZEM';

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: AppRole;
  isActive: boolean;
}

export interface AuthRequest extends Request {
  profile?: UserProfile;
}

async function getOrSyncProfile(decoded: DecodedIdToken): Promise<UserProfile> {
  const existingByUid = await db
    .select({
      id: profiles.id,
      uid: profiles.uid,
      email: profiles.email,
      fullName: profiles.fullName,
      phone: profiles.phone,
      role: profiles.role,
      isActive: profiles.isActive,
    })
    .from(profiles)
    .where(eq(profiles.uid, decoded.uid))
    .limit(1);

  if (existingByUid.length > 0) {
    return existingByUid[0] as UserProfile;
  }

  const email = (decoded.email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) {
    throw new Error('MISSING_EMAIL');
  }
  if (decoded.email_verified === false) {
    throw new Error('EMAIL_NOT_VERIFIED');
  }

  const displayName = (decoded.name || '').trim() || email.split('@')[0];

  const resolved = await db.transaction(async (tx) => {
    const insideUid = await tx
      .select({
        id: profiles.id,
        uid: profiles.uid,
        email: profiles.email,
        fullName: profiles.fullName,
        phone: profiles.phone,
        role: profiles.role,
        isActive: profiles.isActive,
      })
      .from(profiles)
      .where(eq(profiles.uid, decoded.uid))
      .limit(1);

    if (insideUid.length > 0) {
      return { profile: insideUid[0], event: null as null | 'BOOTSTRAP' | 'LINKED' };
    }

    // 1. Verifica se esta Conta Google foi pré-cadastrada pelo Administrador único
    const invitedByEmail = await tx
      .select()
      .from(profiles)
      .where(sql`LOWER(${profiles.email}) = LOWER(${email})`)
      .limit(1);

    if (invitedByEmail.length > 0) {
      const target = invitedByEmail[0];
      const [updated] = await tx
        .update(profiles)
        .set({
          uid: decoded.uid,
          email,
          fullName: target.fullName?.trim() ? target.fullName : displayName,
          updatedAt: new Date(),
        })
        .where(eq(profiles.id, target.id))
        .returning({
          id: profiles.id,
          uid: profiles.uid,
          email: profiles.email,
          fullName: profiles.fullName,
          phone: profiles.phone,
          role: profiles.role,
          isActive: profiles.isActive,
        });

      return { profile: updated, event: 'LINKED' as const };
    }

    // 2. Se ainda não existir nenhum Administrador, a primeira Conta Google assume o único lugar de Administrador
    const adminRows = await tx
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.role, 'ADMINISTRADOR'))
      .limit(1);

    if (adminRows.length === 0) {
      const [inserted] = await tx
        .insert(profiles)
        .values({
          uid: decoded.uid,
          email,
          fullName: displayName,
          phone: '',
          passwordHash: '',
          role: 'ADMINISTRADOR',
          isActive: true,
          invitedBy: 'SYSTEM_BOOTSTRAP',
        })
        .returning({
          id: profiles.id,
          uid: profiles.uid,
          email: profiles.email,
          fullName: profiles.fullName,
          phone: profiles.phone,
          role: profiles.role,
          isActive: profiles.isActive,
        });

      await tx.insert(userRoles).values({
        userId: inserted.id,
        role: 'ADMINISTRADOR',
        assignedBy: email,
      });

      return { profile: inserted, event: 'BOOTSTRAP' as const };
    }

    // 3. Já existe Administrador único e esta Conta Google não foi cadastrada por ele
    throw new Error('UNINVITED_USER');
  });

  if (resolved.event === 'BOOTSTRAP') {
    await db
      .insert(auditLogs)
      .values({
        userId: resolved.profile.id,
        userEmail: resolved.profile.email,
        action: 'BOOTSTRAP_SINGLE_ADMIN',
        entityType: 'PROFILE',
        entityId: String(resolved.profile.id),
        details: 'Administrador único registado via Conta Google',
      })
      .catch(() => {});
  } else if (resolved.event === 'LINKED') {
    await db
      .insert(auditLogs)
      .values({
        userId: resolved.profile.id,
        userEmail: resolved.profile.email,
        action: 'LINK_GOOGLE_ACCOUNT',
        entityType: 'PROFILE',
        entityId: String(resolved.profile.id),
        details: `Conta Google associada ao perfil (${resolved.profile.role})`,
      })
      .catch(() => {});
  }

  return resolved.profile as UserProfile;
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Não autorizado: inicie sessão com a sua Conta Google.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Token de autenticação em falta.' });
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (err) {
    console.warn('Falha ao validar token Google/Firebase:', err instanceof Error ? err.message : err);
    return res.status(401).json({ error: 'Sessão Google inválida ou expirada. Entre novamente.' });
  }

  try {
    const profile = await getOrSyncProfile(decoded);
    if (!profile.isActive) {
      return res.status(403).json({
        error: 'A sua conta está desactivada. Contacte o Administrador único do sistema.',
      });
    }

    req.profile = profile;
    next();
  } catch (error: unknown) {
    const code = error instanceof Error ? error.message : '';
    if (code === 'UNINVITED_USER') {
      return res.status(403).json({
        error:
          'Acesso restrito. Apenas o Administrador único e os colaboradores cadastrados por ele podem entrar com a Conta Google.',
      });
    }
    if (code === 'MISSING_EMAIL' || code === 'EMAIL_NOT_VERIFIED') {
      return res.status(403).json({
        error: 'A Conta Google precisa de um endereço de email verificado para aceder.',
      });
    }
    console.error('Erro na verificação da conta:', error);
    return res.status(500).json({ error: 'Falha ao validar utilizador na base de dados.' });
  }
};

export const requireRole = (allowedRoles: AppRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.profile) {
      return res.status(401).json({ error: 'Não autenticado.' });
    }
    if (req.profile.role === 'ADMINISTRADOR' || allowedRoles.includes(req.profile.role)) {
      return next();
    }
    return res.status(403).json({
      error: `Sem permissão para esta operação. Perfil actual: ${req.profile.role}.`,
    });
  };
};
