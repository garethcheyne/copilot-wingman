#!/usr/bin/env node
/**
 * Reset two-factor authentication for one account — for when its
 * authenticator and backup codes are both lost. Signs the account out
 * everywhere; at the next sign-in the password is checked and then a new
 * authenticator must be set up before anything else works.
 *
 * Needs access to the server (it runs against the database directly), so it
 * can't be used remotely:
 *   docker compose exec proxy node scripts/reset-mfa.mjs <email>
 */
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import pg from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, '../../.env') });

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error('Usage: node scripts/reset-mfa.mjs <email>');
  process.exit(2);
}

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error('DATABASE_URL is not set');
  process.exit(2);
}

const pool = new pg.Pool({ connectionString: DATABASE_URL });
const client = await pool.connect();
try {
  await client.query('BEGIN');
  const { rows } = await client.query('SELECT id FROM "user" WHERE email = $1 FOR UPDATE', [email]);
  if (!rows[0]) {
    await client.query('ROLLBACK');
    console.error(`No account with email ${email}`);
    process.exitCode = 1;
  } else {
    const id = rows[0].id;
    await client.query('DELETE FROM "twoFactor" WHERE "userId" = $1', [id]);
    await client.query('UPDATE "user" SET "twoFactorEnabled" = false, "updatedAt" = NOW() WHERE id = $1', [id]);
    const sessions = await client.query('DELETE FROM "session" WHERE "userId" = $1', [id]);
    await client.query('COMMIT');
    console.log(`✓ Two-factor reset for ${email}; ${sessions.rowCount} session(s) signed out.`);
    console.log('  The next sign-in asks for the password, then a new authenticator.');
  }
} catch (err) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('✗ Failed:', err.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
