import { createServer, type Server } from 'node:http';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { databaseId } from '@evdnt/core';
import { mockAi } from '../../core/test/daily-setup';
import { runDashboard } from '../src/dashboard';
import { addSampleData } from '../src/demo/sample-data';
import { createServer as createApi, startServer } from '../src/server';
import { createDatabase } from './setup';

let database: Awaited<ReturnType<typeof createDatabase>>;
let port: number;
let opened: string[];
const cleanups: (() => unknown)[] = [];

const listen = (server: Server, host: string, onPort: number) =>
  new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen(onPort, host, () => {
      cleanups.push(() => server.close());
      resolve((server.address() as { port: number }).port);
    });
  });
const run = (untilStopped: () => Promise<void> = async () => {}) =>
  runDashboard({
    databaseFile: database.file,
    ai: mockAi(),
    webFolder: database.folder,
    port,
    openBrowser: (url) => opened.push(url),
    untilStopped,
  });

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  database = await createDatabase();
  opened = [];
  // Any free port, instead of the 4000 of a dashboard that may be open now.
  const probe = createServer();
  port = await listen(probe, '127.0.0.1', 0);
  await new Promise((resolve) => probe.close(resolve));
});
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
  vi.restoreAllMocks();
  database.remove();
});

test('starts, opens the browser, and frees the port when stopped', async () => {
  let status = 0;
  await run(async () => {
    status = (await fetch(`http://127.0.0.1:${port}/api/days`)).status;
  });
  expect(opened).toEqual([`http://localhost:${port}`]);
  expect(status).toBe(200);
  await expect(fetch(`http://127.0.0.1:${port}/api/days`)).rejects.toThrow();
});

test('reuses a dashboard with the same database', async () => {
  const { app } = await startServer({ db: database.db, ai: mockAi(), databaseId: databaseId(database.file), port });
  cleanups.push(() => app.close());
  const untilStopped = vi.fn(async () => {});
  await run(untilStopped);
  expect(opened).toEqual([`http://localhost:${port}`]);
  expect(untilStopped).not.toHaveBeenCalled();
});

test.each(['127.0.0.1', '::1'])('takes the next port when another program uses it on %s', async (host) => {
  await listen(createServer((_, reply) => reply.end('hi')), host, port);
  await run();
  expect(opened).toHaveLength(1);
  expect(Number(opened[0]!.split(':').at(-1))).toBeGreaterThan(port);
});

test('takes the next port when a dashboard shows another database', async () => {
  const { app } = await startServer({ db: database.db, ai: mockAi(), databaseId: 'other', port });
  cleanups.push(() => app.close());
  await run();
  expect(Number(opened[0]!.split(':').at(-1))).toBeGreaterThan(port);
});

test('the demo has the numbers of the design', async () => {
  await addSampleData(database.db);
  const app = await createApi({ db: database.db, ai: mockAi() });
  cleanups.push(() => app.close());
  const get = async (url: string) => (await app.inject({ url, headers: { host: 'localhost' } })).json();
  const count = (list: { name?: string; project?: { name: string }; items: number }[]) =>
    list.map((e) => [e.name ?? e.project?.name, e.items]);

  const days = await get('/api/days');
  expect(days).toMatchObject({ month: '2026-12', totals: { items: 33, activeDays: 16 } });
  expect(days.strip.filter((d: { stars: number }) => d.stars > 0)).toHaveLength(5);
  const stats = await get('/api/stats');
  expect(stats.totals).toEqual({ items: 82, activeDays: 53, stars: 5, firstDate: '2026-10-04' });
  expect(count(stats.byProject)).toEqual([['bookshop', 36], ['fleet-api', 32], ['evdnt', 14]]);
  expect(count(stats.byType)).toEqual([
    ['Feature', 34], ['Bug fix', 19], ['Performance', 11], ['Architecture', 10], ['Integration', 8],
  ]);
  expect(count(stats.byTech.slice(0, 5))).toEqual([
    ['TypeScript', 38], ['Node.js', 35], ['PostgreSQL', 22], ['Flutter', 19], ['SQLite', 12],
  ]);
  const { projects } = await get('/api/projects');
  expect(projects.map((p: { name: string; thisMonth: object }) => [p.name, p.thisMonth])).toEqual([
    ['evdnt', { items: 14, weeks: [2, 4, 4, 4] }],
    ['bookshop', { items: 11, weeks: [2, 3, 4, 2] }],
    ['fleet-api', { items: 8, weeks: [2, 2, 2, 2] }],
  ]);
});
