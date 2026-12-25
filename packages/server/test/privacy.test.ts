import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { loginTries } from '@evdnt/core';
import { findIpHeader } from '../src/auth';
import { findAddress } from '../src/online';
import { createServer, startServer, type ServerOptions } from '../src/server';
import { addProject, createDatabase } from './setup';

const PASSWORD = 'correct horse battery';
let database: Awaited<ReturnType<typeof createDatabase>>;
let itemId: string;
const apps: FastifyInstance[] = [];

const create = async (options: Partial<ServerOptions> = {}) => {
  const app = await createServer({ db: database.db, ...options });
  apps.push(app);
  return app;
};
const createOnline = (options: Partial<ServerOptions> = {}) =>
  create({ host: '0.0.0.0', password: PASSWORD, address: 'https://log.example.com', ...options });

const login = (app: FastifyInstance, password: string, over: { ip?: string; headers?: object } = {}) =>
  app.inject({
    method: 'POST',
    url: '/api/login',
    headers: { host: 'log.example.com', ...over.headers },
    remoteAddress: over.ip ?? '1.1.1.1',
    payload: { password },
  });
const cookieOf = (reply: Awaited<ReturnType<typeof login>>) => `evdnt_session=${reply.cookies[0]!.value}`;
const online = { host: 'log.example.com' };
const status = async (app: FastifyInstance, url: string, headers: object = {}, method: 'GET' | 'PATCH' | 'POST' = 'GET') =>
  (await app.inject({ method, url, headers: { host: 'localhost:4000', ...headers }, ...(method === 'PATCH' && { payload: { star: true } }) })).statusCode;

beforeEach(async () => {
  database = await createDatabase();
  itemId = (await addProject(database.db, 'shop', [{ title: 'Cart', lastDate: '2026-12-02' }])).ids.Cart!;
});
afterEach(async () => {
  vi.useRealTimers();
  for (const app of apps.splice(0)) await app.close();
  database.remove();
});

test('without a password it listens on 127.0.0.1 only', async () => {
  const { app } = await startServer({ db: database.db, port: 0 });
  apps.push(app);
  expect(app.addresses()).toMatchObject([{ address: '127.0.0.1' }]);
});

test('it refuses to go online without a password, or with a short one', async () => {
  await expect(create({ host: '0.0.0.0' })).rejects.toThrow('Set EVDNT_PASSWORD');
  await expect(create({ host: '::' })).rejects.toThrow('Set EVDNT_PASSWORD');
  await expect(create({ host: '0.0.0.0', password: 'x'.repeat(11) })).rejects.toThrow('at least 12');
  await createOnline({ password: 'x'.repeat(12) });
  await expect(createOnline({ address: undefined })).rejects.toThrow('Set EVDNT_ADDRESS');
  await create({ password: 'short' });
});

test('without a password, an unknown Host is rejected', async () => {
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

test('online, other websites are rejected too', async () => {
  const app = await createOnline();
  expect((await login(app, PASSWORD, { headers: { origin: 'https://evil.com' } })).statusCode).toBe(403);
  expect((await login(app, PASSWORD, { headers: { 'sec-fetch-site': 'cross-site' } })).statusCode).toBe(403);
  expect((await login(app, PASSWORD, { headers: { origin: 'https://log.example.com' } })).statusCode).toBe(200);
});

test('every API address except login needs a session', async () => {
  const app = await createOnline();
  for (const url of [
    '/api/days', '/api/days/2026-12-02', '/api/items', `/api/items/${itemId}`, '/api/projects', '/api/reports',
    '/api/stats', '/api/search?q=cart', '/api/status', '/api/nothing', '/api/%64ays',
  ]) {
    expect(await status(app, url, online), url).toBe(401);
  }
  expect(await status(app, `/api/items/${itemId}`, online, 'PATCH')).toBe(401);
  expect(await status(app, '/api/reports/month/generate', online, 'POST')).toBe(401);
  for (const url of ['//api/days', '/API/days']) expect(await status(app, url, online), url).toBe(404);
  const cookie = cookieOf(await login(app, PASSWORD));
  expect(await status(app, '/api/days', { ...online, cookie })).toBe(200);
});

test('the session cookie is signed, HttpOnly, Secure, SameSite=Lax and lasts 30 days', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const app = await createOnline();
  const reply = await login(app, PASSWORD);
  expect(reply.cookies).toEqual([
    expect.objectContaining({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: 30 * 24 * 3600 }),
  ]);
  const cookie = cookieOf(reply);
  const [expires, signature] = cookie.split('=')[1]!.split('.');
  for (const fake of [`${Number(expires) + 1}.${signature}`, `${expires}.`, `${expires}`, '', `${expires}.${signature}x`]) {
    expect(await status(app, '/api/days', { ...online, cookie: `evdnt_session=${fake}` }), fake).toBe(401);
  }
  vi.setSystemTime(Date.now() + 29 * 24 * 3600_000);
  expect(await status(app, '/api/days', { ...online, cookie })).toBe(200);
  // The server checks the time too, because a copied cookie does not expire by itself.
  vi.setSystemTime(Date.now() + 2 * 24 * 3600_000);
  expect(await status(app, '/api/days', { ...online, cookie })).toBe(401);
});

test('a session survives a restart, but not a new password', async () => {
  const cookie = cookieOf(await login(await createOnline(), PASSWORD));
  expect(await status(await createOnline(), '/api/days', { ...online, cookie })).toBe(200);
  expect(await status(await createOnline({ password: 'another password' }), '/api/days', { ...online, cookie })).toBe(401);
});

test('five wrong passwords block that address for 15 minutes, and only that one', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const app = await createOnline();
  // Sent at once, so that trying in parallel gives no extra tries.
  const replies = await Promise.all(Array.from({ length: 7 }, () => login(app, 'wrong')));
  expect(replies.map((r) => r.statusCode).sort()).toEqual([401, 401, 401, 401, 429, 429, 429]);
  expect(replies[0]!.json().error).toEqual({ code: 'wrong_password', message: 'Wrong password. 4 tries left.', triesLeft: 4 });
  const blocked = await login(app, PASSWORD);
  expect([blocked.statusCode, blocked.headers['retry-after']]).toEqual([429, '900']);
  expect((await login(app, PASSWORD, { ip: '2.2.2.2' })).statusCode).toBe(200);
  vi.setSystemTime(Date.now() + 15 * 60_000 - 1000);
  expect((await login(app, PASSWORD)).statusCode).toBe(429);
  vi.setSystemTime(Date.now() + 1000);
  expect((await login(app, PASSWORD)).statusCode).toBe(200);
});

test('only the address of the page is accepted as Host and Origin', async () => {
  const app = await createOnline();
  for (const host of ['evil.com', 'localhost', 'log.example.com.evil.com', 'log.example.com:81', '']) {
    expect(await status(app, '/api/days', { host }), host).toBe(403);
    expect(await status(app, '/', { host, accept: 'text/html' }), host).toBe(403);
    // Render asks under its own name whether the page is up.
    expect(await status(app, '/healthz', { host }), host).toBe(200);
  }
  for (const origin of ['http://log.example.com', 'https://log.example.com:81', 'null']) {
    const headers = { origin, 'sec-fetch-site': 'same-origin' };
    expect((await login(app, PASSWORD, { headers })).statusCode, origin).toBe(403);
  }
});

test('a restart does not give new tries, and no address is saved', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const first = await createOnline();
  for (let i = 0; i < 5; i++) await login(first, 'wrong');
  await first.close();
  vi.setSystemTime(Date.now() + 4 * 60_000);
  const reply = await login(await createOnline(), PASSWORD);
  expect([reply.statusCode, reply.headers['retry-after']]).toEqual([429, '660']);
  expect(reply.json().error.message).toBe('Too many tries. Wait 11 minutes, then try again.');
  const rows = await database.db.select().from(loginTries);
  expect(rows).toHaveLength(1);
  expect(JSON.stringify(rows)).not.toContain('1.1.1.1');
  vi.setSystemTime(Date.now() + 11 * 60_000);
  expect((await login(await createOnline(), PASSWORD)).statusCode).toBe(200);
  expect(await database.db.select().from(loginTries)).toEqual([]);
});

test('log out removes the cookie', async () => {
  const app = await createOnline();
  const cookie = cookieOf(await login(app, PASSWORD));
  const get = async () => (await app.inject({ url: '/api/status', headers: { ...online, cookie } })).json();
  expect(await get()).toMatchObject({ canLogOut: true });
  const reply = await app.inject({ method: 'POST', url: '/api/logout', headers: { ...online, cookie } });
  expect(reply.cookies).toEqual([expect.objectContaining({ name: 'evdnt_session', value: '', maxAge: 0, path: '/' })]);
});

test('after a newer evdnt changed the database, the page says so', async () => {
  await database.db.run("insert into __drizzle_migrations (hash, created_at) values ('x', 9999999999999)");
  const app = await createOnline();
  const reply = await app.inject({ url: '/api/days', headers: online });
  expect([reply.statusCode, reply.json().error.code]).toEqual([503, 'old_version']);
  expect((await login(app, PASSWORD)).statusCode).toBe(503);
});

test('a made-up header gives no extra tries', async () => {
  const app = await createOnline();
  const send = (i: number) =>
    login(app, 'wrong', {
      headers: { 'x-forwarded-for': `9.9.9.${i}`, 'x-real-ip': `9.9.9.${i}`, forwarded: `for=9.9.9.${i}` },
    });
  for (let i = 0; i < 5; i++) await send(i);
  expect((await send(6)).statusCode).toBe(429);
});

test('behind a proxy, only the header that the proxy sets counts', async () => {
  const app = await createOnline({ ipHeader: 'x-real-ip' });
  const send = (ip: string, i = 0) =>
    login(app, 'wrong', { ip: '100.64.0.2', headers: { 'x-real-ip': ip, 'x-forwarded-for': `9.9.9.${i}` } });
  for (let i = 0; i < 5; i++) await send('5.5.5.5', i);
  expect((await send('5.5.5.5', 6)).statusCode).toBe(429);
  expect((await send('6.6.6.6')).statusCode).toBe(401);
  // One visitor has a whole IPv6 network.
  for (let i = 0; i < 5; i++) await send(`2001:db8:1:2::${i + 1}`);
  expect((await send('2001:db8:1:2:aaaa::1')).statusCode).toBe(429);
  expect((await send('2001:db8:1:3::1')).statusCode).toBe(401);
  // Anything that is not one address counts for the proxy itself.
  for (let i = 0; i < 5; i++) await send(`junk ${i}`);
  expect((await send('7.7.7.7, 8.8.8.8')).statusCode).toBe(429);
});

test('the header is known for each hosting service, and off anywhere else', () => {
  expect(findIpHeader({ RENDER: 'true' })).toBe('cf-connecting-ip');
  expect(findIpHeader({})).toBeUndefined();
  expect(findIpHeader({ RAILWAY_ENVIRONMENT_ID: 'x' })).toBe('x-real-ip');
  expect(findIpHeader({ FLY_APP_NAME: 'x' })).toBe('fly-client-ip');
  expect(findIpHeader({ EVDNT_IP_HEADER: 'CF-Connecting-IP', FLY_APP_NAME: 'x' })).toBe('cf-connecting-ip');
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
  const site = await createOnline({ webFolder });
  expect(await status(site, '/api/nothing', { ...online, accept: 'text/html' })).toBe(401);
  expect(await status(site, '/', { ...online, accept: 'text/html' })).toBe(200);
  expect((await app.inject({ url: '/.env', headers: { host: 'localhost' } })).statusCode).toBe(404);
  expect((await app.inject({ url: '/', headers: { host: 'evil.com' } })).headers['x-robots-tag']).toBeDefined();
});

test('the address comes from the hosting service, or is set by hand', () => {
  expect(findAddress({})).toBeUndefined();
  expect(findAddress({ RENDER_EXTERNAL_HOSTNAME: 'evil.com' })).toBeUndefined();
  const render = { RENDER: 'true', RENDER_EXTERNAL_HOSTNAME: 'evdnt-1.onrender.com' };
  expect(findAddress(render)).toBe('https://evdnt-1.onrender.com');
  expect(findAddress({ ...render, EVDNT_ADDRESS: 'https://log.example.com/' })).toBe('https://log.example.com');
  expect(() => findAddress({ EVDNT_ADDRESS: 'http://log.example.com' })).toThrow('EVDNT_ADDRESS');
});
