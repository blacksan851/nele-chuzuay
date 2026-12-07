import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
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
      connectionTimeoutMillis: 15000,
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
      connectionTimeoutMillis: 15000,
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
    connectionTimeoutMillis: 15000,
  };
}

export const createPool = () => {
  if (!global._postgresPool) {
    const connectionString = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;

    if (connectionString && connectionString.trim()) {
      global._postgresPool = new Pool(buildPoolConfigFromUrl(connectionString));
    } else {
      global._postgresPool = new Pool({
        host: process.env.SQL_HOST,
        user: process.env.SQL_USER,
        password: process.env.SQL_PASSWORD,
        database: process.env.SQL_DB_NAME,
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 15000,
      });
    }

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
export { pool };
