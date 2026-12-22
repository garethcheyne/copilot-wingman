import crypto from 'crypto';
import { pool } from '../db/client.js';
import { buildIpMatcher, parseIpRule } from './client-ip.js';
import { normaliseOrigin } from './origins.js';

const KEY_PREFIX = 'wm_';

/** Generate a cryptographically random API key: wm_<48 hex chars> */
function generateKey(): string {
  return KEY_PREFIX + crypto.randomBytes(24).toString('hex');
}

/** SHA-256 hash of the full key (what we store) */
function hashKey(key: string): string {
  return crypto.createHash('sha256').update(key).digest('hex');
}

/** Extract display prefix from a full key (first 8 chars after wm_) */
function extractPrefix(key: string): string {
  return key.slice(0, KEY_PREFIX.length + 8);
}

export interface ApiKey {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  defaultModel: string | null;
  rateLimit: number;
  expiresAt: string | null;
  lastUsedAt: string | null;
  requestCount: number;
  isActive: boolean;
  /** Addresses / CIDR ranges the key may be used from. Empty = anywhere. */
  allowedIps: string[];
  /** Browser origins the key may be used from. Empty = any (or none). */
  allowedOrigins: string[];
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateApiKeyInput {
  name: string;
  scopes?: string[];
  defaultModel?: string | null;
  rateLimit?: number;
  expiresAt?: string | null;
  allowedIps?: string[];
  allowedOrigins?: string[];
  createdBy?: string;
}

function rowToApiKey(row: any): ApiKey {
  return {
    id: row.id,
    name: row.name,
    keyPrefix: row.key_prefix,
    scopes: row.scopes ?? [],
    defaultModel: row.default_model ?? null,
    rateLimit: row.rate_limit,
    expiresAt: row.expires_at,
    lastUsedAt: row.last_used_at,
    requestCount: Number(row.request_count),
    isActive: row.is_active,
    allowedIps: row.allowed_ips ?? [],
    allowedOrigins: row.allowed_origins ?? [],
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Create a new API key. Returns the key object + the raw key (only shown once).
 */
export async function createApiKey(input: CreateApiKeyInput): Promise<{ apiKey: ApiKey; rawKey: string }> {
  const rawKey = generateKey();
  const keyHash = hashKey(rawKey);
  const keyPrefix = extractPrefix(rawKey);

  const result = await pool.query(
    `INSERT INTO api_keys (name, key_prefix, key_hash, scopes, default_model, rate_limit, expires_at, allowed_ips, allowed_origins, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING *`,
    [
      input.name,
      keyPrefix,
      keyHash,
      input.scopes ?? [],
      input.defaultModel ?? null,
      input.rateLimit ?? 30,
      input.expiresAt ?? null,
      input.allowedIps ?? [],
      input.allowedOrigins ?? [],
      input.createdBy ?? null,
    ]
  );

  return { apiKey: rowToApiKey(result.rows[0]), rawKey };
}

/** List all API keys (no secrets exposed). */
export async function listApiKeys(): Promise<ApiKey[]> {
  const result = await pool.query(
    `SELECT * FROM api_keys ORDER BY created_at DESC`
  );
  return result.rows.map(rowToApiKey);
}

/** Get a single API key by ID. */
export async function getApiKeyById(id: string): Promise<ApiKey | null> {
  const result = await pool.query(`SELECT * FROM api_keys WHERE id = $1`, [id]);
  return result.rows.length > 0 ? rowToApiKey(result.rows[0]) : null;
}

/** Update an API key (name, scopes, rate limit, active status, expiry). */
export async function updateApiKey(
  id: string,
  updates: Partial<Pick<CreateApiKeyInput, 'name' | 'scopes' | 'defaultModel' | 'rateLimit' | 'expiresAt' | 'allowedIps' | 'allowedOrigins'> & { isActive: boolean }>
): Promise<ApiKey | null> {
  const fields: string[] = [];
  const values: any[] = [];
  let idx = 1;

  if (updates.name !== undefined) { fields.push(`name = $${idx++}`); values.push(updates.name); }
  if (updates.scopes !== undefined) { fields.push(`scopes = $${idx++}`); values.push(updates.scopes); }
  if (updates.defaultModel !== undefined) { fields.push(`default_model = $${idx++}`); values.push(updates.defaultModel); }
  if (updates.rateLimit !== undefined) { fields.push(`rate_limit = $${idx++}`); values.push(updates.rateLimit); }
  if (updates.expiresAt !== undefined) { fields.push(`expires_at = $${idx++}`); values.push(updates.expiresAt); }
  if (updates.isActive !== undefined) { fields.push(`is_active = $${idx++}`); values.push(updates.isActive); }
  if (updates.allowedIps !== undefined) { fields.push(`allowed_ips = $${idx++}`); values.push(updates.allowedIps); }
  if (updates.allowedOrigins !== undefined) { fields.push(`allowed_origins = $${idx++}`); values.push(updates.allowedOrigins); }

  if (fields.length === 0) return getApiKeyById(id);

  fields.push(`updated_at = NOW()`);
  values.push(id);

  const result = await pool.query(
    `UPDATE api_keys SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`,
    values
  );
  return result.rows.length > 0 ? rowToApiKey(result.rows[0]) : null;
}

/** Delete (hard-delete) an API key. */
export async function deleteApiKey(id: string): Promise<boolean> {
  const result = await pool.query(`DELETE FROM api_keys WHERE id = $1`, [id]);
  return (result.rowCount ?? 0) > 0;
}

/**
 * Validate a raw API key from a request header.
 * Returns the key record if valid, null otherwise. Callers check the key's
 * restrictions, then call recordKeyUse().
 */
export async function validateApiKey(rawKey: string): Promise<ApiKey | null> {
  if (!rawKey.startsWith(KEY_PREFIX) || rawKey.length > 128) return null;

  const keyHash = hashKey(rawKey);
  const result = await pool.query(
    `SELECT * FROM api_keys WHERE key_hash = $1 AND is_active = true`,
    [keyHash]
  );

  if (result.rows.length === 0) return null;

  const row = result.rows[0];

  // Check expiry
  if (row.expires_at && new Date(row.expires_at) < new Date()) {
    return null;
  }

  return rowToApiKey(row);
}

/** Update a key's usage stats (fire and forget). */
export function recordKeyUse(id: string): void {
  pool.query(
    `UPDATE api_keys SET last_used_at = NOW(), request_count = request_count + 1 WHERE id = $1`,
    [id]
  ).catch(() => {});
}

// ── Per-key restrictions ────────────────────────────────────────────────────

/**
 * Validate and normalise the allow-lists an admin entered.
 * Returns an error message naming the first bad entry, or the clean lists.
 */
export function parseKeyRestrictions(input: {
  allowedIps?: unknown;
  allowedOrigins?: unknown;
}): { error: string } | { allowedIps?: string[]; allowedOrigins?: string[] } {
  const out: { allowedIps?: string[]; allowedOrigins?: string[] } = {};
  if (input.allowedIps !== undefined) {
    if (!Array.isArray(input.allowedIps)) return { error: 'allowedIps must be an array' };
    const ips: string[] = [];
    for (const raw of input.allowedIps) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      const rule = parseIpRule(raw);
      if (!rule) return { error: `Not an IP address or CIDR range: ${raw}` };
      ips.push(`${rule.address}/${rule.prefix}`);
    }
    out.allowedIps = [...new Set(ips)];
  }
  if (input.allowedOrigins !== undefined) {
    if (!Array.isArray(input.allowedOrigins)) return { error: 'allowedOrigins must be an array' };
    const origins: string[] = [];
    for (const raw of input.allowedOrigins) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      const o = normaliseOrigin(raw);
      if (!o) return { error: `Not an origin (scheme://host[:port]): ${raw}` };
      origins.push(o);
    }
    out.allowedOrigins = [...new Set(origins)];
  }
  return out;
}

/**
 * May this key be used from here? Returns null if so, otherwise why not
 * (for the server log only; callers get a plain 403).
 */
export function keyRestrictionFailure(
  key: Pick<ApiKey, 'allowedIps' | 'allowedOrigins'>,
  clientIp: string,
  origin: string | undefined,
): string | null {
  if (key.allowedIps.length > 0 && !buildIpMatcher(key.allowedIps)(clientIp)) {
    return `ip ${clientIp} not in allow-list`;
  }
  if (origin && key.allowedOrigins.length > 0) {
    const o = normaliseOrigin(origin);
    if (!o || !key.allowedOrigins.includes(o)) return `origin ${origin} not in allow-list`;
  }
  return null;
}
