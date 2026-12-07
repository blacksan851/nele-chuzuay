import { sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { auditLogs, notifications } from '../db/schema.ts';

export const ORDER_STATUSES = [
  'Pedido recebido',
  'Orçamento enviado',
  'Aguardando aprovação',
  'Aguardando pagamento',
  'Design em preparação',
  'Aguardando aprovação da arte',
  'Aguardando materiais',
  'Em produção',
  'Acabamento',
  'Controlo de qualidade',
  'Pronto para entrega',
  'Entregue',
  'Cancelado',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PRODUCTION_AREAS = [
  'Design gráfico',
  'Impressão digital',
  'Recorte de vinil',
  'Personalização de camisetas',
  'Personalização de canecas',
  'Produção de brindes',
  'Letras 2D e 3D',
  'PVC',
  'Acrílico',
  'Backlight',
  'Iluminação LED',
  'Montagem',
  'Acabamento',
] as const;

export function round2(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function todayMaputo(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Maputo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function addDaysMaputo(days: number): string {
  const date = new Date(Date.now() + days * 86400000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Maputo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export async function nextSequentialCode(
  tableName:
    | 'customers'
    | 'suppliers'
    | 'services'
    | 'quotations'
    | 'orders'
    | 'production_orders'
    | 'purchases'
    | 'payments'
    | 'expenses',
  prefix: string,
  includeYear = true
): Promise<string> {
  const year = todayMaputo().slice(0, 4);
  const res = await db.execute(
    sql.raw(`SELECT COALESCE(MAX(id), 0) + 1 AS next_id FROM ${tableName}`)
  );
  const nextId = Number((res.rows[0] as { next_id?: number })?.next_id || 1);
  const padded = String(nextId).padStart(4, '0');
  return includeYear ? `${prefix}-${year}-${padded}` : `${prefix}-${padded}`;
}

export async function logAudit(params: {
  userId?: number | null;
  userEmail?: string | null;
  action: string;
  entityType: string;
  entityId?: string | number;
  details?: string;
}) {
  try {
    await db.insert(auditLogs).values({
      userId: params.userId ?? null,
      userEmail: params.userEmail ?? '',
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId !== undefined ? String(params.entityId) : '',
      details: params.details ?? '',
    });
  } catch (err) {
    console.error('Erro ao registar log de auditoria:', err);
  }
}

export async function createNotification(params: {
  userId?: number | null;
  targetRole?: string;
  title: string;
  message: string;
  type?: 'INFO' | 'WARNING' | 'ALERT' | 'SUCCESS';
  entityType?: string;
  entityId?: number | null;
}) {
  try {
    await db.insert(notifications).values({
      userId: params.userId ?? null,
      targetRole: params.targetRole ?? '',
      title: params.title,
      message: params.message,
      type: params.type ?? 'INFO',
      entityType: params.entityType ?? '',
      entityId: params.entityId ?? null,
    });
  } catch (err) {
    console.error('Erro ao criar notificação:', err);
  }
}
