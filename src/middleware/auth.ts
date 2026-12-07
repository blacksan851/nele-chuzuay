import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { profiles } from '../db/schema.ts';
import { verifySessionToken } from '../server/authCrypto.ts';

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

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Não autorizado: sessão em falta.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  const decoded = verifySessionToken(token);
  if (!decoded) {
    return res.status(401).json({ error: 'Sessão inválida ou expirada. Inicie sessão novamente.' });
  }

  try {
    const rows = await db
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
      .where(eq(profiles.id, decoded.profileId))
      .limit(1);

    const profile = rows[0];
    if (!profile) {
      return res.status(401).json({ error: 'Conta não encontrada.' });
    }
    if (!profile.isActive) {
      return res.status(403).json({ error: 'Conta desactivada. Contacte o Administrador.' });
    }

    req.profile = profile as UserProfile;
    next();
  } catch (error) {
    console.error('Erro na verificação da sessão:', error);
    return res.status(500).json({ error: 'Falha ao validar sessão de utilizador.' });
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
