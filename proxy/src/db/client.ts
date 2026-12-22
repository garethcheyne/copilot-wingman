import Pool from 'pg';

const { Pool: PgPool } = Pool;

/**
 * DATABASE_URL when set (Docker sets it); otherwise, for local dev, the compose
 * database published on 127.0.0.1:POSTGRES_PORT with POSTGRES_PASSWORD.
 */
export function databaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  if (env.DATABASE_URL) return env.DATABASE_URL;
  const password = encodeURIComponent(env.POSTGRES_PASSWORD ?? '');
  return `postgresql://wingman:${password}@127.0.0.1:${env.POSTGRES_PORT || 5440}/wingman`;
}

export const pool = new PgPool({
  connectionString: databaseUrl(),
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  console.error('[db] Unexpected pool error:', err.message);
});

/**
 * Quick connectivity check.
 */
export async function checkDb(): Promise<boolean> {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
