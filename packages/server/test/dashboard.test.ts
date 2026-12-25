import { createServer, type Server } from 'node:http';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { databaseId } from '@evdnt/core';
import { mockAi } from '../../core/test/daily-setup';
import { runDashboard } from '../src/dashboard';
import { addSampleData } from '../src/demo/sample-data';
import { createServer as createApi, startServer } from '../src/server';
import type { Project } from '../src/types';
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

test('the demo has the December of the design, in a full year', async () => {
  await addSampleData(database.db);
  const app = await createApi({ db: database.db, ai: mockAi() });
  cleanups.push(() => app.close());
  const get = async (url: string) => (await app.inject({ url, headers: { host: 'localhost' } })).json();

  const days = await get('/api/days');
  expect(days).toMatchObject({ month: '2026-12', totals: { items: 33, activeDays: 16 } });
  expect(days.strip.filter((d: { stars: number }) => d.stars > 0)).toHaveLength(5);
  const stats = await get('/api/stats');
  expect(stats.totals).toMatchObject({ stars: 5, firstDate: '2025-12-29' });
  const { month, projects } = await get('/api/projects');
  expect(month).toBe('2026-12');
  expect(projects.map((p: Project) => [p.name, p.months[0]!.items, p.months.at(-1)!.month])).toEqual([
    ['evdnt', 14, '2026-12'],
    ['bookshop', 11, '2025-12'],
    ['fleet-api', 8, '2026-03'],
  ]);

  expect(days.months).toHaveLength(13);
  expect(days.months.every((m: { items: number }) => m.items > 0)).toBe(true);
  expect(days.fromCommits).toEqual([]);
  // Older months have only commits, and September has both.
  expect(await get('/api/days?month=2026-05')).toMatchObject({ days: [] });
  const september = await get('/api/days?month=2026-09');
  expect([september.days.length, september.fromCommits.length]).toEqual([5, 4]);
});
