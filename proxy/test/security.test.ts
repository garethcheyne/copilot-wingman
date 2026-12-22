import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Request } from 'express';
import {
  getClientIp,
  isDirectLoopback,
  parseIpRule,
  buildIpMatcher,
  trustedProxies,
  normaliseIp,
} from '../src/services/client-ip.ts';
import { LoginGuard } from '../src/services/login-guard.ts';
import { isAllowedAuthEndpoint } from '../src/middleware/auth-gate.ts';
import { parseKeyRestrictions, keyRestrictionFailure } from '../src/services/api-keys.ts';
import { normaliseOrigin, uiOrigins } from '../src/services/origins.ts';

function req(peer: string, headers: Record<string, string> = {}): Request {
  return { socket: { remoteAddress: peer }, headers } as unknown as Request;
}

// ── Client IP ───────────────────────────────────────────────────────────────

test('forwarding headers are ignored unless the peer is a trusted proxy', () => {
  const proxies = trustedProxies({ TRUSTED_PROXIES: '10.0.0.5' } as NodeJS.ProcessEnv);
  const spoofed = req('203.0.113.9', { 'x-real-ip': '10.0.0.1', 'x-forwarded-for': '10.0.0.1' });
  assert.equal(getClientIp(spoofed, proxies), '203.0.113.9');

  const viaProxy = req('::ffff:10.0.0.5', { 'x-real-ip': '198.51.100.20' });
  assert.equal(getClientIp(viaProxy, proxies), '198.51.100.20');
});

test('X-Forwarded-For is read right to left, skipping our own proxies', () => {
  const proxies = trustedProxies({ TRUSTED_PROXIES: '10.0.0.5' } as NodeJS.ProcessEnv);
  const r = req('10.0.0.5', { 'x-forwarded-for': '6.6.6.6, 198.51.100.20, 10.0.0.5' });
  assert.equal(getClientIp(r, proxies), '198.51.100.20', 'the left-most entry is client-supplied and ignored');
});

test('no trusted proxies configured means the peer address is used', () => {
  const r = req('10.0.0.5', { 'x-real-ip': '1.2.3.4' });
  assert.equal(getClientIp(r, new Set()), '10.0.0.5');
});

test('only a loopback peer without forwarding headers counts as the container itself', () => {
  assert.equal(isDirectLoopback(req('127.0.0.1')), true);
  assert.equal(isDirectLoopback(req('::1')), true);
  assert.equal(isDirectLoopback(req('::ffff:127.0.0.1')), true);
  assert.equal(isDirectLoopback(req('127.0.0.1', { 'x-forwarded-for': '1.2.3.4' })), false);
  assert.equal(isDirectLoopback(req('127.0.0.1', { 'x-real-ip': '1.2.3.4' })), false);
  assert.equal(isDirectLoopback(req('172.18.0.1')), false, 'docker bridge gateway is not loopback');
  assert.equal(isDirectLoopback(req('10.0.0.5')), false);
});

test('IP rules accept addresses and CIDR ranges, reject junk', () => {
  assert.deepEqual(parseIpRule('198.51.100.20'), { address: '198.51.100.20', prefix: 32, family: 'ipv4' });
  assert.deepEqual(parseIpRule('203.0.113.0/24'), { address: '203.0.113.0', prefix: 24, family: 'ipv4' });
  assert.equal(parseIpRule('2606:4700::/32')?.family, 'ipv6');
  for (const bad of ['', 'nope', '1.2.3.4/33', '1.2.3.4/-1', '1.2.3.4/8/1', '300.1.1.1', '1.2.3.4/ 8', '1.2.3.4/0x8']) {
    assert.equal(parseIpRule(bad), null, bad);
  }
  assert.equal(normaliseIp('::FFFF:10.1.2.3'), '10.1.2.3');
});

test('IP matcher checks membership, and an empty list matches nothing', () => {
  const m = buildIpMatcher(['203.0.113.0/24', '198.51.100.20', '2606:4700::/32']);
  assert.equal(m('203.0.113.211'), true);
  assert.equal(m('203.0.114.1'), false);
  assert.equal(m('198.51.100.20'), true);
  assert.equal(m('198.51.100.21'), false);
  assert.equal(m('::ffff:203.0.113.1'), true);
  assert.equal(m('2606:4700:3035::1'), true);
  assert.equal(m('not-an-ip'), false);
  assert.equal(buildIpMatcher([])('1.2.3.4'), false);
});

// ── TOTP ────────────────────────────────────────────────────────────────────

test('an account locks after its failure limit, even from many IPs', () => {
  let t = 0;
  const g = new LoginGuard({ maxPerIp: 100, maxPerAccount: 5, windowMs: 60_000, lockoutMs: 300_000 }, () => t);
  for (let i = 0; i < 4; i++) g.recordFailure(`10.0.0.${i}`, 'admin');
  assert.equal(g.retryAfter('10.9.9.9', 'admin'), 0);
  g.recordFailure('10.0.0.99', 'Admin');
  assert.equal(g.retryAfter('10.9.9.9', 'admin'), 300, 'locked, and usernames are case-insensitive');
  t = 300_000;
  assert.equal(g.retryAfter('10.9.9.9', 'admin'), 0, 'lock expires');
});

test('an IP locks after its failure limit across accounts', () => {
  let t = 0;
  const g = new LoginGuard({ maxPerIp: 3, maxPerAccount: 100, windowMs: 60_000, lockoutMs: 60_000 }, () => t);
  g.recordFailure('6.6.6.6', 'a');
  g.recordFailure('6.6.6.6', 'b');
  assert.equal(g.retryAfter('6.6.6.6', 'c'), 0);
  g.recordFailure('6.6.6.6', 'c');
  assert.ok(g.retryAfter('6.6.6.6', 'anyone') > 0);
  assert.equal(g.retryAfter('7.7.7.7', 'anyone'), 0, 'other IPs unaffected');
});

test('failures outside the window do not add up', () => {
  let t = 0;
  const g = new LoginGuard({ maxPerIp: 100, maxPerAccount: 3, windowMs: 60_000, lockoutMs: 60_000 }, () => t);
  g.recordFailure('1.1.1.1', 'x');
  g.recordFailure('1.1.1.1', 'x');
  t = 61_000;
  g.recordFailure('1.1.1.1', 'x');
  assert.equal(g.retryAfter('1.1.1.1', 'x'), 0);
});

test('success clears the account count but not the IP count', () => {
  const g = new LoginGuard({ maxPerIp: 3, maxPerAccount: 3, windowMs: 60_000, lockoutMs: 60_000 }, () => 0);
  g.recordFailure('1.1.1.1', 'x');
  g.recordFailure('1.1.1.1', 'x');
  g.recordSuccess('x');
  g.recordFailure('2.2.2.2', 'x');
  assert.equal(g.retryAfter('2.2.2.2', 'x'), 0, 'account count restarted');
  g.recordFailure('1.1.1.1', 'y');
  assert.ok(g.retryAfter('1.1.1.1') > 0, 'IP count kept');
});

// ── Key restrictions & origins ──────────────────────────────────────────────

test('key allow-lists are validated and normalised', () => {
  assert.deepEqual(
    parseKeyRestrictions({ allowedIps: ['198.51.100.20', ' 203.0.113.0/24 ', ''], allowedOrigins: ['https://App.Example.com/'] }),
    { allowedIps: ['198.51.100.20/32', '203.0.113.0/24'], allowedOrigins: ['https://app.example.com'] },
  );
  assert.ok('error' in parseKeyRestrictions({ allowedIps: ['10.0.0.0/40'] }));
  assert.ok('error' in parseKeyRestrictions({ allowedIps: 'nope' }));
  assert.ok('error' in parseKeyRestrictions({ allowedOrigins: ['https://x.com/path'] }));
  assert.ok('error' in parseKeyRestrictions({ allowedOrigins: ['javascript:alert(1)'] }));
  assert.deepEqual(parseKeyRestrictions({}), {});
});

test('a key is refused outside its IP and origin allow-lists', () => {
  const open = { allowedIps: [], allowedOrigins: [] };
  assert.equal(keyRestrictionFailure(open, '6.6.6.6', 'https://evil.example'), null, 'no lists = no restriction');

  const k = { allowedIps: ['203.0.113.0/24'], allowedOrigins: ['https://app.example.com'] };
  assert.equal(keyRestrictionFailure(k, '203.0.113.211', 'https://app.example.com'), null);
  assert.equal(keyRestrictionFailure(k, '203.0.113.211', undefined), null, 'server-side caller, no Origin');
  assert.match(keyRestrictionFailure(k, '192.0.2.66', 'https://app.example.com') ?? '', /ip/);
  assert.match(keyRestrictionFailure(k, '203.0.113.211', 'https://evil.example') ?? '', /origin/);
});

test('origins are normalised and the UI list comes from the environment', () => {
  assert.equal(normaliseOrigin('https://Wingman.EXAMPLE.com:443/'), 'https://wingman.example.com');
  assert.equal(normaliseOrigin('http://localhost:3000'), 'http://localhost:3000');
  assert.equal(normaliseOrigin('https://x.com/a'), null);
  assert.equal(normaliseOrigin('https://user:pw@x.com'), null);
  assert.equal(normaliseOrigin('file:///etc/passwd'), null);
  assert.equal(normaliseOrigin('null'), null);
  const ui = uiOrigins({ CORS_ORIGINS: 'https://wingman.example.com, http://localhost:3000', CORS_ORIGIN: 'https://old.example' } as NodeJS.ProcessEnv);
  assert.deepEqual([...ui].sort(), ['http://localhost:3000', 'https://old.example', 'https://wingman.example.com']);
});

test('only the Better Auth endpoints the UI uses are reachable', () => {
  assert.equal(isAllowedAuthEndpoint('POST', '/sign-in/email'), true);
  assert.equal(isAllowedAuthEndpoint('POST', '/two-factor/verify-totp'), true);
  assert.equal(isAllowedAuthEndpoint('GET', '/get-session'), true);
  assert.equal(isAllowedAuthEndpoint('post', '/sign-out/'), true, 'method case and a trailing slash');
  assert.equal(isAllowedAuthEndpoint('POST', '/sign-up/email'), false, 'no sign-up');
  assert.equal(isAllowedAuthEndpoint('POST', '/request-password-reset'), false);
  assert.equal(isAllowedAuthEndpoint('POST', '/two-factor/send-otp'), false);
  assert.equal(isAllowedAuthEndpoint('GET', '/sign-in/email'), false, 'wrong method');
});
