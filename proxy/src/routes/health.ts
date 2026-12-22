import { Router } from 'express';
import type { Request, Response } from 'express';
import { validateConnection } from '../services/copilot-token.js';
import { checkDb } from '../db/client.js';
import { createHealthCheck } from '../services/health-check.js';

export const healthRouter = Router();

const isHealthy = createHealthCheck({
  checkDb,
  checkUpstream: async () => (await validateConnection()).ok,
});

/**
 * GET /health
 *
 * Needs an API key or a signed-in admin, except from inside the container
 * (the Docker healthcheck); see requireKeyOrLoopback in server.ts. Even then
 * it says only whether Wingman can serve requests: no account, error text or
 * timings. Signed-in admins get the details from POST /api/admin/connection/test.
 */
healthRouter.get('/', async (_req: Request, res: Response): Promise<void> => {
  const healthy = await isHealthy();
  res.set('Cache-Control', 'no-store');
  res.status(healthy ? 200 : 503).json({ status: healthy ? 'ok' : 'unavailable' });
});
