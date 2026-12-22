import { BlockList, isIP } from 'node:net';
import type { Request } from 'express';

/**
 * Who is really calling.
 *
 * Wingman sits behind a reverse proxy (OpenResty, itself behind Cloudflare),
 * so the TCP peer is the proxy. The proxy's X-Real-IP / X-Forwarded-For are
 * believed only when the peer is listed in TRUSTED_PROXIES; from anyone else
 * those headers are ignored, because a client can send whatever it likes.
 */

/** Strip the IPv4-mapped IPv6 prefix Node reports for IPv4 peers. */
export function normaliseIp(ip: string | undefined | null): string {
  if (!ip) return '';
  const trimmed = ip.trim();
  return trimmed.toLowerCase().startsWith('::ffff:') && isIP(trimmed.slice(7)) === 4
    ? trimmed.slice(7)
    : trimmed;
}

export function trustedProxies(env: NodeJS.ProcessEnv = process.env): Set<string> {
  return new Set(
    (env.TRUSTED_PROXIES ?? '')
      .split(',')
      .map((s) => normaliseIp(s))
      .filter((s) => isIP(s) !== 0),
  );
}

const LOOPBACK = new Set(['127.0.0.1', '::1']);

function peerOf(req: Request): string {
  return normaliseIp(req.socket?.remoteAddress);
}

function header(req: Request, name: string): string | undefined {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
}

/** The address of the caller, as far as it can be trusted. */
export function getClientIp(req: Request, proxies: Set<string> = trustedProxies()): string {
  const peer = peerOf(req);
  if (!proxies.has(peer)) return peer;

  const realIp = normaliseIp(header(req, 'x-real-ip'));
  if (isIP(realIp)) return realIp;

  // Right-most address that isn't one of our proxies is the one our proxy saw.
  const chain = (header(req, 'x-forwarded-for') ?? '')
    .split(',')
    .map((s) => normaliseIp(s))
    .filter((s) => isIP(s) !== 0);
  for (let i = chain.length - 1; i >= 0; i--) {
    if (!proxies.has(chain[i])) return chain[i];
  }
  return peer;
}

/**
 * A request made from inside the container itself (the Docker healthcheck,
 * `docker compose exec ... wget`). Anything that came through a proxy carries
 * a forwarding header and does not count.
 */
export function isDirectLoopback(req: Request): boolean {
  return (
    LOOPBACK.has(peerOf(req)) &&
    !header(req, 'x-forwarded-for') &&
    !header(req, 'x-real-ip') &&
    !header(req, 'forwarded')
  );
}

/**
 * Parse an allow-list entry: a single address or a CIDR range.
 * Returns null when it isn't valid, so callers can reject bad input.
 */
export function parseIpRule(rule: string): { address: string; prefix: number; family: 'ipv4' | 'ipv6' } | null {
  const [addrPart, prefixPart, extra] = rule.trim().split('/');
  if (extra !== undefined) return null;
  const address = normaliseIp(addrPart);
  const version = isIP(address);
  if (version === 0) return null;
  const max = version === 4 ? 32 : 128;
  const prefix = prefixPart === undefined ? max : Number(prefixPart);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > max || (prefixPart !== undefined && !/^\d+$/.test(prefixPart))) {
    return null;
  }
  return { address, prefix, family: version === 4 ? 'ipv4' : 'ipv6' };
}

/** Build a matcher for an allow-list. Invalid entries are skipped. */
export function buildIpMatcher(rules: string[]): (ip: string) => boolean {
  const list = new BlockList();
  let count = 0;
  for (const rule of rules) {
    const parsed = parseIpRule(rule);
    if (!parsed) continue;
    list.addSubnet(parsed.address, parsed.prefix, parsed.family);
    count++;
  }
  return (ip: string) => {
    if (count === 0) return false;
    const addr = normaliseIp(ip);
    const version = isIP(addr);
    if (version === 0) return false;
    return list.check(addr, version === 4 ? 'ipv4' : 'ipv6');
  };
}
