import { Router } from 'express';
import type { Request, Response } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { pool } from '../db/client.js';
import { auth, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '../services/auth.js';
import { loginGuard } from '../services/login-guard.js';
import { getClientIp } from '../services/client-ip.js';

/**
 * First run. Creates the first admin account, then the UI signs in with it
 * through Better Auth and sets up two-factor authentication.
 *
 *   GET  /api/setup  → { needsSetup }
 *   POST /api/setup  { setupToken, email, password, name? } → { ok: true }
 *
 * Creating the account needs SETUP_TOKEN from the server's environment, so
 * nobody else can claim a fresh install, and works only while no account exists.
 */
export const setupRouter = Router();

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function str(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length <= max ? value : null;
}

async function accountCount(): Promise<number> {
  const ctx = await auth.$context;
  return ctx.internalAdapter.countTotalUsers();
}

setupRouter.get('/', async (_req: Request, res: Response): Promise<void> => {
  try {
    res.json({ needsSetup: (await accountCount()) === 0 });
  } catch (err) {
    console.error('[setup] status error:', err);
    res.status(500).json({ error: 'Internal error' });
  }
});

setupRouter.post('/', async (req: Request, res: Response): Promise<void> => {
  const ip = getClientIp(req);
  const wait = loginGuard.retryAfter(ip);
  if (wait) {
    res.setHeader('Retry-After', String(wait));
    res.status(429).json({ error: 'Too many attempts. Try again later.', retryAfterSeconds: wait });
    return;
  }

  const expected = process.env.SETUP_TOKEN ?? '';
  const given = str(req.body?.setupToken, 500) ?? '';
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  if (expected.length < 16 || !timingSafeEqual(a, b)) {
    loginGuard.recordFailure(ip);
    res.status(403).json({ error: 'Setup is not available' });
    return;
  }

  const email = str(req.body?.email, 254)?.trim().toLowerCase();
  const password = str(req.body?.password, 500);
  const name = str(req.body?.name, 200)?.trim();
  if (!email || !EMAIL.test(email) || !password) {
    res.status(400).json({ error: 'An email address and a password are required' });
    return;
  }
  if (password.length < MIN_PASSWORD_LENGTH || Buffer.byteLength(password) > MAX_PASSWORD_LENGTH) {
    res.status(400).json({ error: `Password must be ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters` });
    return;
  }

  // Serialise setups: only the first can see no accounts.
  const lock = await pool.connect();
  try {
    await lock.query(`SELECT pg_advisory_lock(hashtext('wingman:setup'))`);
    if ((await accountCount()) > 0) {
      res.status(403).json({ error: 'Setup is not available' });
      return;
    }
    const ctx = await auth.$context;
    const user = await ctx.internalAdapter.createUser({
      email,
      name: name || email,
      emailVerified: true,
      role: 'admin',
    }, { method: 'admin' });
    await ctx.internalAdapter.linkAccount({
      userId: user.id,
      providerId: 'credential',
      accountId: user.id,
      password: await ctx.password.hash(password),
    });
    console.log(`[setup] first admin created: ${email}`);
    res.status(201).json({ ok: true });
  } catch (err) {
    console.error('[setup] error:', err);
    res.status(500).json({ error: 'Internal error' });
  } finally {
    await lock.query(`SELECT pg_advisory_unlock(hashtext('wingman:setup'))`).catch(() => {});
    lock.release();
  }
});
