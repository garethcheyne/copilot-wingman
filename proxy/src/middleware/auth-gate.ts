import type { Request, Response, NextFunction } from 'express';
import { CLIENT_IP_HEADER } from '../services/auth.js';
import { getClientIp } from '../services/client-ip.js';
import { originAllowedForSession } from './session-auth.js';

/**
 * The Better Auth endpoints Wingman uses. Everything else under /api/auth
 * (sign-up, password reset by email, OTP by email, …) answers 404, so a
 * plugin default or a future Better Auth endpoint can't open something up.
 */
const ALLOWED = new Set([
  'GET /get-session',
  'POST /sign-in/email',
  'POST /sign-out',
  'POST /change-password',
  'POST /update-user',
  'GET /list-sessions',
  'POST /revoke-session',
  'POST /revoke-sessions',
  'POST /revoke-other-sessions',
  'POST /two-factor/enable',
  'POST /two-factor/disable',
  'POST /two-factor/get-totp-uri',
  'POST /two-factor/verify-totp',
  'POST /two-factor/verify-backup-code',
  'POST /two-factor/generate-backup-codes',
]);

export function isAllowedAuthEndpoint(method: string, path: string): boolean {
  return ALLOWED.has(`${method.toUpperCase()} ${path.replace(/\/+$/, '')}`);
}

/**
 * In front of Better Auth's handler:
 *  - only the endpoints above;
 *  - nothing state-changing from another site's page (Better Auth checks the
 *    Origin only once a cookie is present, so not on a first sign-in);
 *  - bodies only as JSON, which express.json has already read with its
 *    100 KB limit (Better Auth re-reads the parsed body);
 *  - the client address, as TRUSTED_PROXIES works it out, in the one header
 *    Better Auth reads for rate limits, overwriting anything the caller sent.
 */
export function authEndpointGate(req: Request, res: Response, next: NextFunction): void {
  const path = req.path.replace(/^\/api\/auth/, '') || '/';
  if (!isAllowedAuthEndpoint(req.method, path)) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  if (!originAllowedForSession(req)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  if (req.method === 'POST' && req.headers['content-length'] !== '0' && !req.is('application/json')) {
    res.status(415).json({ error: 'Send JSON' });
    return;
  }
  req.headers[CLIENT_IP_HEADER] = getClientIp(req);
  next();
}
