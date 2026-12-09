import dns from 'dns';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.ts';

dns.setDefaultResultOrder('ipv4first');

declare global {
  var _postgresPool: Pool | undefined;
  var _postgresProvider: 'supabase' | 'cloudsql' | 'cloudsql-fallback' | undefined;
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function buildPoolConfigFromUrl(rawUrl: string): PoolConfig {
  const cleaned = rawUrl.trim().replace(/^["']|["']$/g, '');
  const protoMatch = cleaned.match(/^postgres(?:ql)?:\/\//i);
  if (!protoMatch) {
    return {
      connectionString: cleaned,
      ssl: { rejectUnauthorized: false },
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    };
  }

  const rest = cleaned.slice(protoMatch[0].length);
  // Casa o sufixo @host(:porta)?(/db)?(?query)? a partir do fim para aceitar @, /, ?, # na senha
  const tailMatch = rest.match(
    /@(\[[^\]]+\]|[a-zA-Z0-9.-]+)(?::(\d+))?(?:\/([^?]*))?(?:\?(.*))?$/
  );
  if (!tailMatch || tailMatch.index === undefined) {
    return {
      connectionString: cleaned,
      ssl: { rejectUnauthorized: false },
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    };
  }

  const credsPart = rest.slice(0, tailMatch.index);
  const rawHost = tailMatch[1];
  const host = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
  const port = tailMatch[2] ? Number(tailMatch[2]) || 5432 : 5432;
  const database = safeDecodeURIComponent(tailMatch[3] || 'postgres');
  const queryString = tailMatch[4] || '';

  const colonCreds = credsPart.indexOf(':');
  const user = safeDecodeURIComponent(colonCreds >= 0 ? credsPart.slice(0, colonCreds) : credsPart);
  const password = safeDecodeURIComponent(colonCreds >= 0 ? credsPart.slice(colonCreds + 1) : '');

  const isLocal =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    queryString.includes('sslmode=disable') ||
    process.env.DATABASE_SSL === 'false';

  return {
    host,
    port,
    user,
    password,
    database,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  };
}

function hasCloudSqlEnv(): boolean {
  return Boolean(
    process.env.SQL_HOST &&
      process.env.SQL_USER &&
      process.env.SQL_PASSWORD &&
      process.env.SQL_DB_NAME
  );
}

function buildCloudSqlPool(): Pool {
  const newPool = new Pool({
    host: process.env.SQL_HOST,
    user: process.env.SQL_USER,
    password: process.env.SQL_PASSWORD,
    database: process.env.SQL_DB_NAME,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
  });
  newPool.on('error', (err) => {
    console.error('Unexpected error on idle Cloud SQL pool client:', err);
  });
  return newPool;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const connectionString = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;

    if (connectionString && connectionString.trim()) {
      global._postgresPool = new Pool(buildPoolConfigFromUrl(connectionString));
      global._postgresProvider = 'supabase';
    } else {
      global._postgresPool = buildCloudSqlPool();
      global._postgresProvider = 'cloudsql';
    }

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

export let pool: Pool = createPool();
export let db: NodePgDatabase<typeof schema> = drizzle(pool, { schema });

export async function initializeDatabasePool(): Promise<void> {
  const connectionString = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
  if (!connectionString || !connectionString.trim()) {
    return;
  }

  try {
    await Promise.race([
      pool.query('SELECT 1'),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('DATABASE_URL connection probe timed out after 3500ms')), 3500)
      ),
    ]);
    global._postgresProvider = 'supabase';
    console.log('Ligação PostgreSQL (DATABASE_URL) estabelecida com sucesso.');
  } catch (err: unknown) {
    const reason = err instanceof Error ? err.message : String(err);
    console.warn(`Aviso: DATABASE_URL falhou ao ligar (${reason}).`);

    if (hasCloudSqlEnv()) {
      console.warn('A activar Cloud SQL de reserva para manter o sistema operacional.');
      const oldPool = pool;
      const fallbackPool = buildCloudSqlPool();
      try {
        await fallbackPool.query('SELECT 1');
        await oldPool.end().catch(() => {});
        global._postgresPool = fallbackPool;
        global._postgresProvider = 'cloudsql-fallback';
        pool = fallbackPool;
        db = drizzle(fallbackPool, { schema });
        console.log('Ligação Cloud SQL de reserva estabelecida com sucesso.');
      } catch (fallbackErr) {
        console.error('Falha também na ligação Cloud SQL de reserva:', fallbackErr);
        await fallbackPool.end().catch(() => {});
      }
    }
  }
}

export function getDatabaseProvider(): string {
  return global._postgresProvider || 'unknown';
}
