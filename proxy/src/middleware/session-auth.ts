import type { Request, Response, NextFunction } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { auth, SESSION_MAX_MS } from '../services/auth.js';
import { normaliseOrigin, uiOrigins } from '../services/origins.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface SessionUser {
  id: string;
  username: string;
  display_name: string;
  role: string;
}

/**
 * Cross-site request forgery guard for cookie-authenticated requests. The
 * SameSite=Strict cookie already keeps other sites' requests unauthenticated;
 * this also refuses any state-changing request whose Origin isn't the UI's.
 */
export function originAllowedForSession(req: Request): boolean {
  if (SAFE_METHODS.has(req.method)) return true;
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin form posts and non-browser clients send none
  const o = normaliseOrigin(origin);
  return o !== null && uiOrigins().has(o);
}

export type SignInState =
  | { state: 'signed-in'; user: SessionUser }
  /** Password accepted, but no second factor set up yet: only enrolment is allowed. */
  | { state: 'needs-two-factor' }
  | { state: 'signed-out' };

/** Who the session cookie belongs to, and whether they have finished signing in. */
export async function getSignInState(req: Request): Promise<SignInState> {
  const result = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!result) return { state: 'signed-out' };
  const { session, user } = result;
  if (Date.now() - new Date(session.createdAt).getTime() > SESSION_MAX_MS) {
    // Past the absolute limit: Better Auth would keep extending it while it is used.
    await auth.api.revokeSession({ headers: fromNodeHeaders(req.headers), body: { token: session.token } }).catch(() => {});
    return { state: 'signed-out' };
  }
  if (!user.twoFactorEnabled) return { state: 'needs-two-factor' };
  return {
    state: 'signed-in',
    user: { id: user.id, username: user.email, display_name: user.name, role: (user as { role?: string }).role ?? 'admin' },
  };
}

/**
 * The signed-in user (password and second factor), or null.
 * Never throws for a bad or missing session.
 */
export async function sessionUserFrom(req: Request): Promise<SessionUser | null> {
  try {
    const s = await getSignInState(req);
    return s.state === 'signed-in' ? s.user : null;
  } catch (err) {
    console.error('[auth] session lookup failed:', err);
    return null;
  }
}

/**
 * Require a fully signed-in user on admin routes. Attaches `req.user`.
 * A user who still has to set up a second factor gets 403 `two_factor_required`,
 * which the UI turns into the set-up screen.
 */
export async function sessionAuthMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!originAllowedForSession(req)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  try {
    const s = await getSignInState(req);
    if (s.state === 'needs-two-factor') {
      res.status(403).json({ error: 'Set up two-factor authentication first', code: 'two_factor_required' });
      return;
    }
    if (s.state !== 'signed-in') {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    (req as any).user = s.user;
    next();
  } catch (err) {
    console.error('[auth] session validation error:', err);
    res.status(500).json({ error: 'Internal error' });
  }
}
