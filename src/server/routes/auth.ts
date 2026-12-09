import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { profiles } from '../../db/schema.ts';

const router = Router();

function formatDbConnectionError(error: unknown): string | null {
  const errObj =
    (error as { cause?: { code?: string; message?: string }; code?: string; message?: string }) || {};
  const code = errObj.cause?.code || errObj.code || '';
  const msg = (errObj.cause?.message || errObj.message || '').toLowerCase();

  if (code === '42P01' || msg.includes('does not exist')) {
    return 'Tabelas ainda não criadas na base de dados. Execute o script supabase/schema.sql.';
  }
  if (code === '28P01' || msg.includes('password authentication failed')) {
    return 'Falha de autenticação na base de dados configurada em DATABASE_URL.';
  }
  if (
    code === 'ENOTFOUND' ||
    code === 'ECONNREFUSED' ||
    code === 'ETIMEDOUT' ||
    code === 'ENETUNREACH' ||
    code === 'EHOSTUNREACH'
  ) {
    return 'Não foi possível ligar ao servidor PostgreSQL configurado.';
  }
  return null;
}

// Estado público mínimo: informa apenas se o Administrador Único ainda aguarda o primeiro acesso Google
router.get('/status', async (_req, res) => {
  try {
    const existing = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.role, 'ADMINISTRADOR'))
      .limit(1);

    res.json({
      needsAdminSetup: existing.length === 0,
    });
  } catch (error) {
    const dbMsg = formatDbConnectionError(error);
    if (dbMsg) {
      console.warn('Aviso de base de dados em /api/auth/status:', dbMsg);
    } else {
      console.error('Erro ao verificar estado inicial de autenticação:', error);
    }
    res.status(dbMsg ? 503 : 500).json({
      needsAdminSetup: false,
      error: dbMsg || 'Falha ao verificar configuração inicial.',
    });
  }
});

export default router;
