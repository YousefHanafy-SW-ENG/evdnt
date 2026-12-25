import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { mockAi } from '../../core/test/daily-setup';
import { createServer, startServer, type ServerOptions } from '../src/server';
import { addProject, createDatabase } from './setup';

let database: Awaited<ReturnType<typeof createDatabase>>;
let itemId: string;
const apps: FastifyInstance[] = [];

const create = async (options: Partial<ServerOptions> = {}) => {
  const app = await createServer({ db: database.db, ai: mockAi(), ...options });
  apps.push(app);
  return app;
};
const status = async (app: FastifyInstance, url: string, headers: object = {}, method: 'GET' | 'PATCH' = 'GET') =>
  (await app.inject({ method, url, headers: { host: 'localhost:4000', ...headers }, ...(method === 'PATCH' && { payload: { star: true } }) })).statusCode;

beforeEach(async () => {
  database = await createDatabase();
  itemId = (await addProject(database.db, 'shop', [{ title: 'Cart', lastDate: '2026-12-02' }])).ids.Cart!;
});
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  database.remove();
});

test('it listens on 127.0.0.1 only', async () => {
  const { app } = await startServer({ db: database.db, ai: mockAi(), port: 0 });
  apps.push(app);
  expect(app.addresses()).toMatchObject([{ address: '127.0.0.1' }]);
});

test('an unknown Host is rejected', async () => {
  const app = await create();
  for (const host of ['localhost:4000', '127.0.0.1:4001', '[::1]:4000', 'LOCALHOST']) {
    expect(await status(app, '/api/days', { host }), host).toBe(200);
  }
  for (const host of ['evil.com', 'evil.com:4000', 'localhost.evil.com', '127.0.0.1.nip.io:4000']) {
    expect(await status(app, '/api/days', { host }), host).toBe(403);
    expect(await status(app, '/', { host }), host).toBe(403);
  }
});

test('another website can neither read nor change the log', async () => {
  const app = await create();
  const url = `/api/items/${itemId}`;
  for (const headers of [
    { origin: 'https://evil.com' },
    { origin: 'null' },
    { origin: 'http://localhost:3000' },
    { origin: 'https://localhost:4000' },
    { 'sec-fetch-site': 'cross-site' },
    { 'sec-fetch-site': 'same-site' },
  ]) {
    expect(await status(app, '/api/days', headers), JSON.stringify(headers)).toBe(403);
    expect(await status(app, url, headers, 'PATCH'), JSON.stringify(headers)).toBe(403);
  }
  const own = { origin: 'http://localhost:4000', 'sec-fetch-site': 'same-origin' };
  expect(await status(app, url, own, 'PATCH')).toBe(200);
  const reply = await app.inject({ url: '/api/days', headers: { host: 'localhost' } });
  expect(reply.headers['access-control-allow-origin']).toBeUndefined();
});

test('pages, replies and errors send noindex and safe headers', async () => {
  const webFolder = join(database.folder, 'web');
  mkdirSync(join(webFolder, 'assets'), { recursive: true });
  writeFileSync(join(webFolder, 'index.html'), '<h1>evdnt</h1>');
  writeFileSync(join(webFolder, 'assets/a.js'), '1');
  writeFileSync(join(webFolder, '.env'), 'x');
  const app = await create({ webFolder });
  const headers = { host: 'localhost', accept: 'text/html' };
  for (const [url, code, cache] of [
    ['/', 200, 'no-cache'],
    ['/projects', 200, 'no-cache'],
    ['/assets/a.js', 200, /immutable/],
    ['/api/days', 200, 'no-store'],
    ['/api/nothing', 404, 'no-store'],
  ] as const) {
    const reply = await app.inject({ url, headers });
    expect(reply.statusCode, url).toBe(code);
    expect(reply.headers, url).toMatchObject({
      'x-robots-tag': 'noindex, nofollow',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'content-security-policy': expect.stringContaining("default-src 'self'"),
      'cache-control': cache instanceof RegExp ? expect.stringMatching(cache) : cache,
    });
  }
  expect((await app.inject({ url: '/.env', headers: { host: 'localhost' } })).statusCode).toBe(404);
  expect((await app.inject({ url: '/', headers: { host: 'evil.com' } })).headers['x-robots-tag']).toBeDefined();
});
