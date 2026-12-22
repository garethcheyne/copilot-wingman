import { test } from 'node:test';
import assert from 'node:assert/strict';
import { databaseUrl } from '../src/db/client.js';

test('DATABASE_URL wins when set', () => {
  assert.equal(databaseUrl({ DATABASE_URL: 'postgresql://a:b@db:5432/x' } as NodeJS.ProcessEnv), 'postgresql://a:b@db:5432/x');
});

test('without DATABASE_URL, local dev uses the compose database from .env', () => {
  assert.equal(
    databaseUrl({ POSTGRES_PASSWORD: 'p@ss/word', POSTGRES_PORT: '5999' } as NodeJS.ProcessEnv),
    'postgresql://wingman:p%40ss%2Fword@127.0.0.1:5999/wingman',
  );
  assert.equal(databaseUrl({ POSTGRES_PASSWORD: 'x' } as NodeJS.ProcessEnv), 'postgresql://wingman:x@127.0.0.1:5440/wingman');
});
