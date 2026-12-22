#!/usr/bin/env node
/**
 * Reset users — removes all accounts and sessions, re-triggering the setup flow
 * (which then needs SETUP_TOKEN).
 * Usage: docker compose exec proxy node scripts/reset-users.mjs
 */
import 'dotenv/config';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import pg from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, '../../.env') });

// Docker sets DATABASE_URL; on the host, build it from the repo .env.
const DATABASE_URL =
  process.env.DATABASE_URL ??
  `postgresql://wingman:${encodeURIComponent(process.env.POSTGRES_PASSWORD ?? '')}@127.0.0.1:${process.env.POSTGRES_PORT || 5440}/wingman`;

const pool = new pg.Pool({ connectionString: DATABASE_URL });

try {
  // Better Auth's tables (sessions, accounts and two-factor rows cascade), then the legacy ones.
  await pool.query('DELETE FROM "user"');
  await pool.query('DELETE FROM user_sessions');
  await pool.query('DELETE FROM users');
  const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM "user"');
  console.log(`✓ All users and sessions removed (${rows[0].count} users remaining)`);
  console.log('  Next visit will trigger the setup flow.');
} catch (err) {
  console.error('✗ Failed to reset users:', err.message);
  process.exit(1);
} finally {
  await pool.end();
}
