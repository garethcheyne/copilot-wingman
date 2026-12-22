import { pool } from '../db/client.js';

/**
 * Which browser origins may call Wingman.
 *
 * - The web UI's own origin(s) come from CORS_ORIGINS (and the older
 *   CORS_ORIGIN): only these may use a signed-in session.
 * - An API key may list extra origins for browser-based callers; those may
 *   call the API with that key, nothing else.
 *
 * Origins only constrain browsers. Anything outside a browser can send any
 * Origin it likes, which is why per-key IP allow-lists exist.
 */

/** `https://Example.com:443/` → `https://example.com`. Null for anything that isn't an http(s) origin. */
export function normaliseOrigin(value: string | undefined | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username || url.password) return null;
    // An origin has no path; reject anything that tries to carry one.
    if (url.pathname !== '/' || url.search || url.hash) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function parseList(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((s) => normaliseOrigin(s))
    .filter((s): s is string => s !== null);
}

/** Origins of the web UI (may use sessions). */
export function uiOrigins(env: NodeJS.ProcessEnv = process.env): Set<string> {
  return new Set([...parseList(env.CORS_ORIGINS), ...parseList(env.CORS_ORIGIN)]);
}

// Union of every active key's allowed_origins, refreshed in the background.
let keyOrigins = new Set<string>();
let keyOriginsLoadedAt = 0;
let loading: Promise<void> | null = null;
const KEY_ORIGINS_TTL_MS = 60_000;

async function loadKeyOrigins(): Promise<void> {
  const result = await pool.query<{ origin: string }>(
    `SELECT DISTINCT unnest(allowed_origins) AS origin FROM api_keys WHERE is_active = true`,
  );
  keyOrigins = new Set(result.rows.map((r) => normaliseOrigin(r.origin)).filter((o): o is string => o !== null));
  keyOriginsLoadedAt = Date.now();
}

/** Call after a key's origins change so CORS picks it up straight away. */
export function invalidateKeyOrigins(): void {
  keyOriginsLoadedAt = 0;
}

async function currentKeyOrigins(): Promise<Set<string>> {
  if (Date.now() - keyOriginsLoadedAt > KEY_ORIGINS_TTL_MS) {
    loading ??= loadKeyOrigins()
      .catch((err) => console.error('[origins] could not load key origins:', (err as Error).message))
      .finally(() => {
        loading = null;
      });
    await loading;
  }
  return keyOrigins;
}

/** May a browser on this origin make cross-origin requests at all? */
export async function isCorsAllowed(origin: string): Promise<boolean> {
  const o = normaliseOrigin(origin);
  if (!o) return false;
  if (uiOrigins().has(o)) return true;
  return (await currentKeyOrigins()).has(o);
}
