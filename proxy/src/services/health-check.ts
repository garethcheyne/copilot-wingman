/**
 * Cached health check for the public /health endpoint.
 *
 * The endpoint needs no auth, so callers must not be able to drive work with
 * it: each result is cached and concurrent callers share one check in flight.
 * Without this, every hit made two GitHub API calls with the stored token.
 */

export interface HealthCheckDeps {
  checkDb: () => Promise<boolean>;
  /** Whether the GitHub Copilot connection works. */
  checkUpstream: () => Promise<boolean>;
  /** How long a result stands, in ms. Failures are re-checked sooner. */
  dbTtlMs?: number;
  upstreamTtlMs?: number;
  failureTtlMs?: number;
  now?: () => number;
}

function cached(
  check: () => Promise<boolean>,
  okTtlMs: number,
  failureTtlMs: number,
  now: () => number,
): () => Promise<boolean> {
  let value: boolean | null = null;
  let checkedAt = 0;
  let inFlight: Promise<boolean> | null = null;

  return () => {
    if (value !== null && now() - checkedAt < (value ? okTtlMs : failureTtlMs)) {
      return Promise.resolve(value);
    }
    if (!inFlight) {
      inFlight = check()
        .catch(() => false)
        .then((ok) => {
          value = ok;
          checkedAt = now();
          return ok;
        })
        .finally(() => {
          inFlight = null;
        });
    }
    return inFlight;
  };
}

export function createHealthCheck(deps: HealthCheckDeps): () => Promise<boolean> {
  const now = deps.now ?? Date.now;
  const failureTtlMs = deps.failureTtlMs ?? 30_000;
  const db = cached(deps.checkDb, deps.dbTtlMs ?? 10_000, failureTtlMs, now);
  const upstream = cached(deps.checkUpstream, deps.upstreamTtlMs ?? 300_000, failureTtlMs, now);

  return async () => {
    const [dbOk, upstreamOk] = await Promise.all([db(), upstream()]);
    return dbOk && upstreamOk;
  };
}
