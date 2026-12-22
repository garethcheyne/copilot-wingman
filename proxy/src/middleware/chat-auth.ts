import type { Request, Response, NextFunction } from 'express';
import { validateApiKey, keyRestrictionFailure, recordKeyUse, type ApiKey } from '../services/api-keys.js';
import { resolveModel, scopeAllows } from '../services/model-resolver.js';
import { getClientIp, isDirectLoopback } from '../services/client-ip.js';
import { originAllowedForSession, sessionUserFrom } from './session-auth.js';

/**
 * API caller auth. Accepts either:
 * 1. The web UI's session cookie (signed in with password + MFA).
 * 2. An API key (`Authorization: Bearer wm_...` or `x-api-key: wm_...`),
 *    used from an address and origin the key allows.
 *
 * Runs before the request body is read, so unauthenticated callers can't
 * make Wingman parse large bodies. Every failure is the same plain 401; the
 * reason goes to the server log only.
 */

function presentedKey(req: Request): string | null {
  const auth = req.headers['authorization'];
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const x = req.headers['x-api-key'];
  return typeof x === 'string' && x.startsWith('wm_') ? x.trim() : null;
}

function unauthorized(res: Response): void {
  res.status(401).json({ error: 'Unauthorized' });
}

/** Validate the presented API key and its IP/origin restrictions. */
async function authenticateKey(req: Request): Promise<ApiKey | null> {
  const raw = presentedKey(req);
  if (!raw) return null;
  const key = await validateApiKey(raw);
  if (!key) return null;
  const ip = getClientIp(req);
  const failure = keyRestrictionFailure(key, ip, req.headers.origin);
  if (failure) {
    console.warn(`[auth] key ${key.keyPrefix} refused: ${failure}`);
    return null;
  }
  recordKeyUse(key.id);
  return key;
}

/** Session cookie or API key. For /api/chat and /api/models. */
export async function requireApiCaller(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (presentedKey(req)) {
      const key = await authenticateKey(req);
      if (!key) return unauthorized(res);
      (req as any).apiKeyRecord = key;
      return next();
    }
    if (!originAllowedForSession(req)) return unauthorized(res);
    const user = await sessionUserFrom(req);
    if (!user) return unauthorized(res);
    (req as any).user = user;
    next();
  } catch (err) {
    console.error('[auth] caller validation error:', err);
    res.status(500).json({ error: 'Internal error' });
  }
}

/**
 * For /health and /openapi.json: an API key, a signed-in admin, or a request
 * from inside the container itself (the Docker healthcheck).
 */
export async function requireKeyOrLoopback(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (isDirectLoopback(req)) return next();
  return requireApiCaller(req, res, next);
}

/**
 * Model scope, once the body is parsed (API-key callers only). Fills in the
 * key's default model, resolves aliases and retired models, and checks the
 * model that will actually be used.
 */
export async function enforceModelScope(req: Request, res: Response, next: NextFunction): Promise<void> {
  const apiKey = (req as any).apiKeyRecord as ApiKey | undefined;
  if (!apiKey) return next();

  try {
    req.body = req.body ?? {};
    if (!req.body.model && apiKey.defaultModel) req.body.model = apiKey.defaultModel;

    const requested = req.body.model;
    if (typeof requested !== 'string' || !requested) {
      if (apiKey.scopes.length > 0) {
        res.status(400).json({ error: 'model is required for this API key', allowed_models: apiKey.scopes });
        return;
      }
      return next();
    }

    const requireChat = /\/completions\/?$/.test(req.path);
    const resolved = await resolveModel(requested, { requireChat, allowed: apiKey.scopes });
    (req as any).wingmanResolved = resolved; // reused by the route (single resolve/log per request)

    if (!scopeAllows(apiKey.scopes, resolved.model)) {
      res.status(403).json({
        error: `API key not authorized for model '${requested}'`,
        allowed_models: apiKey.scopes,
      });
      return;
    }
    next();
  } catch (err) {
    console.error('[auth] model scope error:', err);
    res.status(500).json({ error: 'Internal error' });
  }
}
