import { Router } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { files } from '../../db/schema.ts';
import type { AuthRequest } from '../../middleware/auth.ts';
import { logAudit } from '../utils.ts';

const router = Router();

const STORAGE_ROOT = path.resolve(process.cwd(), 'storage');
const ALLOWED_BUCKETS = ['logos', 'artes_clientes', 'producao', 'comprovativos', 'documentos'] as const;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

function resolveSafeBucketPath(bucket: string, fileName: string): string {
  const bucketDir = path.resolve(STORAGE_ROOT, bucket);
  const resolved = path.resolve(bucketDir, path.basename(fileName));
  if (!resolved.startsWith(bucketDir + path.sep)) {
    throw new Error('INVALID_PATH');
  }
  return resolved;
}

router.get('/', async (req: AuthRequest, res) => {
  try {
    const entityType = String(req.query.entityType || '');
    const entityId = Number(req.query.entityId || 0);
    if (!entityType || Number.isNaN(entityId)) {
      const all = await db.select().from(files).orderBy(desc(files.createdAt)).limit(100);
      return res.json(all);
    }
    const rows = await db
      .select()
      .from(files)
      .where(and(eq(files.entityType, entityType), eq(files.entityId, entityId)))
      .orderBy(desc(files.createdAt));
    res.json(rows);
  } catch (error) {
    console.error('Erro ao listar ficheiros:', error);
    res.status(500).json({ error: 'Falha ao listar ficheiros.' });
  }
});

router.post('/upload', upload.single('file'), async (req: AuthRequest, res) => {
  try {
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'Nenhum ficheiro enviado.' });

    const bucket = String(req.body?.bucket || 'documentos');
    if (!ALLOWED_BUCKETS.includes(bucket as (typeof ALLOWED_BUCKETS)[number])) {
      return res.status(400).json({ error: 'Bucket inválido.' });
    }

    const entityType = String(req.body?.entityType || 'ORDER');
    const entityId = Number(req.body?.entityId || 0);
    const safeOriginal = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storedName = `${Date.now()}_${safeOriginal}`;

    const bucketDir = path.resolve(STORAGE_ROOT, bucket);
    fs.mkdirSync(bucketDir, { recursive: true });
    const targetPath = resolveSafeBucketPath(bucket, storedName);
    fs.writeFileSync(targetPath, file.buffer);

    const [created] = await db
      .insert(files)
      .values({
        bucket,
        fileName: storedName,
        originalName: file.originalname,
        mimeType: file.mimetype || 'application/octet-stream',
        sizeBytes: file.size,
        storagePath: `${bucket}/${storedName}`,
        entityType,
        entityId,
        uploadedBy: req.profile?.id,
      })
      .returning();

    await logAudit({
      userId: req.profile?.id,
      userEmail: req.profile?.email,
      action: 'UPLOAD_FILE',
      entityType: 'FILE',
      entityId: created.id,
      details: `${bucket}/${file.originalname}`,
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Erro no upload de ficheiro:', error);
    res.status(500).json({ error: 'Falha ao guardar ficheiro.' });
  }
});

router.get('/:id/download', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [record] = await db.select().from(files).where(eq(files.id, id)).limit(1);
    if (!record) return res.status(404).json({ error: 'Ficheiro não encontrado.' });

    if (!ALLOWED_BUCKETS.includes(record.bucket as (typeof ALLOWED_BUCKETS)[number])) {
      return res.status(400).json({ error: 'Bucket inválido.' });
    }

    const safePath = resolveSafeBucketPath(record.bucket, record.fileName);
    if (!fs.existsSync(safePath)) {
      return res.status(404).json({ error: 'Ficheiro indisponível no armazenamento.' });
    }

    const safeHeaderName = record.originalName.replace(/["\r\n\\]/g, '_');
    res.setHeader('Content-Type', record.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${safeHeaderName}"`);
    res.sendFile(safePath);
  } catch (error) {
    console.error('Erro ao transferir ficheiro:', error);
    res.status(500).json({ error: 'Falha ao transferir ficheiro.' });
  }
});

router.delete('/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [record] = await db.select().from(files).where(eq(files.id, id)).limit(1);
    if (!record) return res.status(404).json({ error: 'Ficheiro não encontrado.' });

    const safePath = resolveSafeBucketPath(record.bucket, record.fileName);
    if (fs.existsSync(safePath)) {
      fs.unlinkSync(safePath);
    }

    await db.delete(files).where(eq(files.id, id));
    res.json({ ok: true });
  } catch (error) {
    console.error('Erro ao eliminar ficheiro:', error);
    res.status(500).json({ error: 'Falha ao eliminar ficheiro.' });
  }
});

export default router;
