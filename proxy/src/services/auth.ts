/**
 * Sign-in for the Wingman UI: Better Auth. Email and password, then a
 * mandatory second factor
 * (authenticator app, with backup codes).
 *
 *   /api/auth/*            Better Auth's handler, behind an allow-list (server.ts)
 *   /api/setup             first account, needs SETUP_TOKEN (routes/setup.ts)
 *   getSignedInUser(req)   the signed-in user, or why not (middleware/session-auth.ts)
 *
 * API keys are not Better Auth's: they stay in api_keys, with their own
 * scopes and IP / origin allow-lists (services/api-keys.ts).
 */
import { betterAuth } from 'better-auth';
import { twoFactor } from 'better-auth/plugins';
import bcrypt from 'bcrypt';
import { pool } from '../db/client.js';
import { uiOrigins } from './origins.js';

export const APP_NAME = 'Wingman';

/** Cookies are `wingman.session_token` (`__Secure-wingman.…` over https). */
export const COOKIE_PREFIX = 'wingman';

/**
 * Set by server.ts from the address TRUSTED_PROXIES says is the client,
 * overwriting whatever the caller sent. Better Auth reads only this header,
 * for its rate limits and the session's IP.
 */
export const CLIENT_IP_HEADER = 'x-wingman-client-ip';

export const MIN_PASSWORD_LENGTH = 12;
/** bcrypt only reads the first 72 bytes. */
export const MAX_PASSWORD_LENGTH = 72;
const BCRYPT_COST = 12;

/** Signed out after this long without a request. Better Auth extends the session as it is used. */
const SESSION_IDLE_SECONDS = 12 * 60 * 60;
/** Signed out this long after signing in, however active (checked in session-auth). */
export const SESSION_MAX_MS = 7 * 24 * 60 * 60 * 1000;

/** The address people reach Wingman at, e.g. https://wingman.example.com. */
export function publicUrl(env: NodeJS.ProcessEnv = process.env): string {
  const url = env.BETTER_AUTH_URL || env.PUBLIC_URL || `http://localhost:${env.PROXY_PORT ?? 3200}`;
  return url.replace(/\/+$/, '');
}

export const auth = betterAuth({
  appName: APP_NAME,
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: publicUrl(),
  basePath: '/api/auth',
  database: pool,
  // Unsafe requests to /api/auth must come from the UI.
  trustedOrigins: () => [...uiOrigins(process.env), new URL(publicUrl()).origin],
  emailAndPassword: {
    enabled: true,
    // Nobody signs up. The first account comes from /api/setup.
    disableSignUp: true,
    minPasswordLength: MIN_PASSWORD_LENGTH,
    maxPasswordLength: MAX_PASSWORD_LENGTH,
    // Wingman's passwords were bcrypt before Better Auth; keeping bcrypt means
    // the existing account signs in with the password it already has.
    password: {
      hash: (password) => bcrypt.hash(password, BCRYPT_COST),
      verify: ({ hash, password }) => bcrypt.compare(password, hash),
    },
    revokeSessionsOnPasswordReset: true,
  },
  user: {
    additionalFields: {
      role: { type: 'string', defaultValue: 'admin', input: false },
    },
    // No email changes and no self-deletion through the API.
    changeEmail: { enabled: false },
    deleteUser: { enabled: false },
  },
  session: {
    expiresIn: SESSION_IDLE_SECONDS,
    updateAge: 60 * 60,
  },
  // Better Auth turns rate limits on only when NODE_ENV is production; Wingman wants them always.
  rateLimit: {
    enabled: true,
    window: 60,
    max: 60,
    customRules: {
      '/sign-in/email': { window: 15 * 60, max: 10 },
      '/two-factor/*': { window: 15 * 60, max: 15 },
      '/change-password': { window: 15 * 60, max: 5 },
    },
  },
  advanced: {
    cookiePrefix: COOKIE_PREFIX,
    // Better Auth skips its origin check when NODE_ENV is test; keep it on everywhere.
    disableOriginCheck: false,
    disableCSRFCheck: false,
    useSecureCookies: process.env.COOKIE_SECURE !== 'false',
    defaultCookieAttributes: { sameSite: 'strict', httpOnly: true },
    ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    // Wingman's ids are uuids, and the existing account keeps its id.
    database: { generateId: 'uuid' },
  },
  plugins: [
    twoFactor({
      issuer: APP_NAME,
      backupCodeOptions: { amount: 10, length: 12 },
    }),
  ],
});

export type AuthSession = typeof auth.$Infer.Session;
