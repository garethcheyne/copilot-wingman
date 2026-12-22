import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHealthCheck } from '../src/services/health-check.ts';

function counter(result: boolean | (() => boolean)) {
  const fn = async () => {
    fn.calls++;
    return typeof result === 'function' ? result() : result;
  };
  fn.calls = 0;
  return fn;
}

test('healthy only when both the database and the upstream are up', async () => {
  for (const [db, up, expected] of [[true, true, true], [true, false, false], [false, true, false]] as const) {
    const check = createHealthCheck({ checkDb: counter(db), checkUpstream: counter(up) });
    assert.equal(await check(), expected);
  }
});

test('repeated calls inside the cache window do not re-check upstream', async () => {
  let t = 0;
  const db = counter(true);
  const up = counter(true);
  const check = createHealthCheck({ checkDb: db, checkUpstream: up, now: () => t });

  for (let i = 0; i < 50; i++) await check();
  assert.equal(up.calls, 1);
  assert.equal(db.calls, 1);

  t = 299_999;
  await check();
  assert.equal(up.calls, 1, 'upstream still cached just inside 5 minutes');

  t = 300_000;
  await check();
  assert.equal(up.calls, 2, 'upstream re-checked after 5 minutes');
});

test('concurrent callers share one check in flight', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let calls = 0;
  const check = createHealthCheck({
    checkDb: async () => true,
    checkUpstream: async () => {
      calls++;
      await gate;
      return true;
    },
  });

  const pending = Array.from({ length: 20 }, () => check());
  release();
  assert.deepEqual(await Promise.all(pending), Array(20).fill(true));
  assert.equal(calls, 1);
});

test('a failure is re-checked sooner than a success', async () => {
  let t = 0;
  let upOk = false;
  const up = counter(() => upOk);
  const check = createHealthCheck({ checkDb: counter(true), checkUpstream: up, now: () => t });

  assert.equal(await check(), false);
  upOk = true;
  t = 29_999;
  assert.equal(await check(), false, 'failure still cached');
  t = 30_000;
  assert.equal(await check(), true, 'recovered after the failure window');
  assert.equal(up.calls, 2);
});

test('a check that throws counts as down', async () => {
  const check = createHealthCheck({
    checkDb: async () => true,
    checkUpstream: async () => {
      throw new Error('GitHub token invalid (401)');
    },
  });
  assert.equal(await check(), false);
});
