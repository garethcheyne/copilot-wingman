/**
 * Brute-force protection for sign-in.
 *
 * Failures are counted per client IP and per account. Past the limit the
 * IP or account is locked out for the lockout period, whether or not the next
 * password is right, so guessing can't continue at a slower pace.
 * In memory: Wingman runs as one process, and a restart clearing the counts
 * is acceptable.
 */

export interface GuardLimits {
  /** Failures from one IP before it is locked out. */
  maxPerIp: number;
  /** Failures against one account before it is locked out. */
  maxPerAccount: number;
  windowMs: number;
  lockoutMs: number;
}

export const DEFAULT_LIMITS: GuardLimits = {
  maxPerIp: 10,
  maxPerAccount: 5,
  windowMs: 15 * 60_000,
  lockoutMs: 15 * 60_000,
};

interface Entry {
  failures: number[];
  lockedUntil: number;
}

export class LoginGuard {
  private entries = new Map<string, Entry>();

  constructor(
    private limits: GuardLimits = DEFAULT_LIMITS,
    private now: () => number = Date.now,
  ) {}

  private entry(key: string): Entry {
    let e = this.entries.get(key);
    if (!e) {
      e = { failures: [], lockedUntil: 0 };
      this.entries.set(key, e);
    }
    return e;
  }

  /** Seconds until the caller may try again, or 0 if they may try now. */
  retryAfter(ip: string, account?: string): number {
    const t = this.now();
    const keys = [`ip:${ip}`, ...(account ? [`acct:${account.toLowerCase()}`] : [])];
    let until = 0;
    for (const k of keys) {
      const e = this.entries.get(k);
      if (e && e.lockedUntil > t) until = Math.max(until, e.lockedUntil);
    }
    return until > t ? Math.ceil((until - t) / 1000) : 0;
  }

  recordFailure(ip: string, account?: string): void {
    const t = this.now();
    const pairs: [string, number][] = [[`ip:${ip}`, this.limits.maxPerIp]];
    if (account) pairs.push([`acct:${account.toLowerCase()}`, this.limits.maxPerAccount]);
    for (const [k, max] of pairs) {
      const e = this.entry(k);
      e.failures = e.failures.filter((f) => t - f < this.limits.windowMs);
      e.failures.push(t);
      if (e.failures.length >= max) {
        e.lockedUntil = t + this.limits.lockoutMs;
        e.failures = [];
      }
    }
    this.prune(t);
  }

  /** A successful sign-in clears the account's count (not the IP's). */
  recordSuccess(account: string): void {
    this.entries.delete(`acct:${account.toLowerCase()}`);
  }

  private prune(t: number): void {
    if (this.entries.size < 10_000) return;
    for (const [k, e] of this.entries) {
      if (e.lockedUntil <= t && e.failures.every((f) => t - f >= this.limits.windowMs)) this.entries.delete(k);
    }
  }
}

export const loginGuard = new LoginGuard();
