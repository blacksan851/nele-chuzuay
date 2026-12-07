import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq, sql } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { profiles } from '../db/schema.ts';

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
  user?: DecodedIdToken;
  profile?: UserProfile;
}

export async function getOrSyncProfile(decoded: DecodedIdToken): Promise<UserProfile> {
  const email = (decoded.email || '').toLowerCase();
  const uid = decoded.uid;
  const displayName = decoded.name || email.split('@')[0] || 'Utilizador';

  // 1. Check by UID
  const byUid = await db.select().from(profiles).where(eq(profiles.uid, uid)).limit(1);
  if (byUid.length > 0) {
    return byUid[0] as UserProfile;
  }

  // 2. Check if pre-invited by email
  if (email) {
    const byEmail = await db.select().from(profiles).where(eq(profiles.email, email)).limit(1);
    if (byEmail.length > 0) {
      const updated = await db
        .update(profiles)
        .set({
          uid,
          fullName: byEmail[0].fullName || displayName,
          updatedAt: new Date(),
        })
        .where(eq(profiles.id, byEmail[0].id))
        .returning();
      return updated[0] as UserProfile;
    }
  }

  // 3. First user bootstrap: if profiles table is empty, first authenticated user becomes ADMINISTRADOR
  const countRes = await db.select({ count: sql<number>`count(*)::int` }).from(profiles);
  const totalProfiles = countRes[0]?.count ?? 0;

  if (totalProfiles === 0) {
    const inserted = await db
      .insert(profiles)
      .values({
        uid,
        email: email || `${uid}@nellpchuzuay.local`,
        fullName: displayName,
        role: 'ADMINISTRADOR',
        isActive: true,
        invitedBy: 'SYSTEM_BOOTSTRAP',
      })
      .onConflictDoUpdate({
        target: profiles.uid,
        set: { email: email || `${uid}@nellpchuzuay.local`, updatedAt: new Date() },
      })
      .returning();
    return inserted[0] as UserProfile;
  }

  // 4. Strictly internal ERP: reject unknown public sign-ups unless invited by Administrator
  throw new Error('UNINVITED_USER');
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Não autorizado: token em falta.' });
  }

  const token = authHeader.split('Bearer ')[1];
  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;

    const profile = await getOrSyncProfile(decodedToken);
    if (!profile.isActive) {
      return res.status(403).json({ error: 'Conta desactivada. Contacte o Administrador.' });
    }
    req.profile = profile;
    next();
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : '';
    if (msg === 'UNINVITED_USER') {
      return res.status(403).json({
        error:
          'Acesso restrito aos colaboradores da Nellp Chuzuay. Solicite o convite ao Administrador.',
      });
    }
    console.error('Erro na verificação de autenticação:', error);
    return res.status(401).json({ error: 'Sessão inválida ou expirada.' });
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
