import './load-env.js'; // must stay first: loads .env before other modules read it
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { chatRouter } from './routes/chat.js';
import { healthRouter } from './routes/health.js';
import { adminRouter } from './routes/admin.js';
import { apiKeysRouter } from './routes/api-keys.js';
import { setupRouter } from './routes/setup.js';
import { modelsRouter } from './routes/models.js';
import { openApiRouter } from './routes/openapi.js';
import { versionRouter } from './routes/version.js';
import { startModelSync } from './services/model-sync.js';
import { startDbPurge } from './services/db-purge.js';
import { seedLlmStatsKeyFromEnv } from './services/llm-stats-seed.js';
import { checkAuthSecret, checkEncryptionKey } from './services/startup-checks.js';
import { isCorsAllowed } from './services/origins.js';

checkEncryptionKey();
checkAuthSecret();
import { requireApiCaller, requireKeyOrLoopback, enforceModelScope } from './middleware/chat-auth.js';
import { rateLimitMiddleware } from './middleware/rate-limit.js';
import { sessionAuthMiddleware } from './middleware/session-auth.js';
import { authEndpointGate } from './middleware/auth-gate.js';
import { toNodeHandler } from 'better-auth/node';
import { auth } from './services/auth.js';

const app = express();
const PORT = parseInt(process.env.PROXY_PORT ?? '3200', 10);

app.disable('x-powered-by');
// The client address is worked out from TRUSTED_PROXIES (services/client-ip.ts),
// never from forwarding headers Express would trust on its own.
app.set('trust proxy', false);

// Security headers. This server only returns JSON, so the CSP forbids everything.
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// CORS — only the web UI's origins (CORS_ORIGINS) and origins an API key
// explicitly allows. Everything else gets no CORS headers, so browsers on
// other sites can't read responses.
app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, false);
    isCorsAllowed(origin).then((ok) => callback(null, ok), () => callback(null, false));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Api-Key', 'X-Wingman-User', 'X-Wingman-Conversation'],
  maxAge: 600,
}));

// Small bodies everywhere until the caller is known. /api/chat takes up to
// 20 MB (base64 images and PDFs), but only after authentication.
const smallJson = express.json({ limit: '100kb' });
const largeJson = express.json({ limit: '20mb' });
app.use((req: Request, res: Response, next: NextFunction) =>
  req.path.startsWith('/api/chat') ? next() : smallJson(req, res, next),
);

// Health — an API key, a signed-in admin, or the container's own healthcheck.
// Mounted under both paths so reverse proxies that only forward /api/* reach it.
app.use('/health', requireKeyOrLoopback, healthRouter);
app.use('/api/health', requireKeyOrLoopback, healthRouter);

// OpenAPI spec — for callers that already have a key (or a signed-in admin).
app.use('/openapi.json', requireKeyOrLoopback, openApiRouter);

// Sign-in — the only routes reachable without credentials. Better Auth,
// limited to the endpoints the UI uses (middleware/auth-gate.ts).
app.all('/api/auth/{*any}', authEndpointGate, toNodeHandler(auth));
app.use('/api/setup', setupRouter);

// Admin routes — require a signed-in user (password and second factor)
app.use('/api/admin/api-keys', sessionAuthMiddleware, apiKeysRouter);
app.use('/api/admin/version', sessionAuthMiddleware, versionRouter);
app.use('/api/admin', sessionAuthMiddleware, adminRouter);

// Models — same callers as chat
app.use('/api/models', requireApiCaller, rateLimitMiddleware, modelsRouter);

// Chat — the web UI's session, or an API key used within its restrictions
app.use('/api/chat', requireApiCaller, largeJson, enforceModelScope, rateLimitMiddleware, chatRouter);

// Anything else: a plain 404, not Express's HTML page.
app.use((_req: Request, res: Response) => {
  res.status(404).json({ error: 'Not found' });
});

// Errors: no stack traces or internals to the caller.
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ error: 'Request body too large' });
    return;
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON' });
    return;
  }
  console.error('[proxy] unhandled error:', err);
  res.status(500).json({ error: 'Internal error' });
});

// Start
app.listen(PORT, '0.0.0.0', () => {
  console.log(`[proxy] Copilot proxy listening on port ${PORT}`);

  // Seed LLM Stats key from env if not already in DB
  seedLlmStatsKeyFromEnv().catch(err => {
    console.error('[proxy] LLM Stats key seed failed:', err.message);
  });

  // Start background model sync (fetches upstream, populates DB)
  startModelSync().catch(err => {
    console.error('[proxy] Model sync startup failed:', err.message);
  });

  // Start background DB purge (removes data older than DATA_RETENTION_DAYS)
  startDbPurge().catch(err => {
    console.error('[proxy] DB purge startup failed:', err.message);
  });
});

export default app;
