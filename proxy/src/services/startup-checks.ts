import { createHash } from 'node:crypto';

/**
 * SHA-256 of ENCRYPTION_KEY values known to be compromised (committed to the
 * repo at some point). Stored as hashes so the keys themselves aren't repeated.
 */
const COMPROMISED_KEY_HASHES = new Set([
  '492c36a6641668ad3e0b8a224c61a45834c88dc6d9d2e93c806138d0a1a37924', // the CI workflow's test key in earlier versions
]);

/** Exit on a missing, weak or known-leaked ENCRYPTION_KEY. */
export function checkEncryptionKey(): void {
  const key = process.env.ENCRYPTION_KEY ?? '';
  if (key.length < 32) {
    console.error('[startup] ENCRYPTION_KEY is missing or shorter than 32 characters. Generate one with: openssl rand -hex 32');
    process.exit(1);
  }
  const hash = createHash('sha256').update(key).digest('hex');
  if (COMPROMISED_KEY_HASHES.has(hash)) {
    console.error(
      '[startup] SECURITY: ENCRYPTION_KEY is a known-leaked value (it was committed to the repo). ' +
      'Refusing to start. Rotate it: see scripts/rotate-encryption-key.mjs',
    );
    process.exit(1);
  }
}

/**
 * Exit on a missing or weak BETTER_AUTH_SECRET. It signs the session cookies
 * and encrypts the two-factor secrets, so it must be its own random value.
 */
export function checkAuthSecret(): void {
  const secret = process.env.BETTER_AUTH_SECRET ?? '';
  if (secret.length < 32) {
    console.error('[startup] BETTER_AUTH_SECRET is missing or shorter than 32 characters. Generate one with: openssl rand -hex 32');
    process.exit(1);
  }
  if (secret === process.env.ENCRYPTION_KEY) {
    console.error('[startup] BETTER_AUTH_SECRET must not be the same value as ENCRYPTION_KEY.');
    process.exit(1);
  }
}
