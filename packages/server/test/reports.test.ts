import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { workItems, type AiProvider } from '@evdnt/core';
import { mockAi, reportReply } from '../../core/test/daily-setup';
import { createServer } from '../src/server';
import { addProject, createDatabase } from './setup';

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: FastifyInstance;
let shop: Awaited<ReturnType<typeof addProject>>;
let ai: ReturnType<typeof mockAi>;
let release: ReturnType<typeof vi.fn<() => void>>;

const call = async (method: 'GET' | 'PATCH' | 'POST', url: string, payload?: object) => {
  const reply = await app.inject({ method, url: `/api${url}`, headers: { host: 'localhost' }, payload });
  return { status: reply.statusCode, body: reply.json() };
};
const get = async (query = '?period=month&date=2026-11-15') => (await call('GET', `/reports${query}`)).body;
const generate = (more = {}) => call('POST', '/reports/month/generate', { date: '2026-11-15', ...more });
const idle = () => vi.waitFor(async () => expect((await get()).writing.state).toBe('idle'));

const start = async (provider: AiProvider | undefined, lock: () => Promise<() => void> = async () => release) => {
  app = await createServer({ db: database.db, ai: provider, lock, onError: () => {} });
};
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 25, 12));
  database = await createDatabase();
  shop = await addProject(database.db, 'shop', [
    { title: 'Cart', lastDate: '2026-11-02' },
    { title: 'Login', lastDate: '2026-11-20' },
    { title: 'Queue', lastDate: '2026-09-08' },
  ]);
  ai = mockAi();
  release = vi.fn();
});
afterEach(async () => {
  await app.close();
  database.remove();
  vi.useRealTimers();
});

test('a period has its numbers and neighbors, also without a report', async () => {
  await start(ai);
  expect(await get()).toMatchObject({
    start: '2026-11-01', name: 'November 2026', range: '1 to 30 November', isCurrent: false, items: 2,
    previous: '2026-09-01', after: '2026-12-01', report: null, writing: { state: 'idle' },
    projects: [{ project: { name: 'shop' }, items: 2 }],
  });
  // Without a date: the last month with work, because December has none.
  expect(await get('')).toMatchObject({ start: '2026-11-01' });
  expect(await get('?period=week&date=2026-11-20')).toMatchObject({ start: '2026-11-15', items: 1 });
  expect((await call('GET', '/reports?period=day')).status).toBe(400);
});

test('two requests write one report, in the background', async () => {
  let finish = () => {};
  const wait = new Promise<void>((resolve) => (finish = resolve));
  ai.onReport = (input) => wait.then(() => reportReply(input));
  await start(ai);
  const replies = await Promise.all([generate(), generate()]);
  expect(replies.map((r) => r.body.writing.state)).toEqual(['running', 'running']);
  finish();
  await idle();
  expect(ai.calls).toBe(1);
  expect(release).toHaveBeenCalledTimes(1);
  const { report, isOutdated } = await get();
  expect(report).toMatchObject({ headline: 'I built things.', edited: false, highlights: [{ title: 'Cart', date: '2026-11-02' }] });
  expect(report.markdown).toContain('2 pieces of work: shop 2.');
  expect(isOutdated).toBe(false);

  await call('PATCH', `/items/${shop.ids.Login}`, { result: 'Better' });
  expect((await get()).isOutdated).toBe(true);
});

test('edits are only replaced after a confirmation', async () => {
  await start(ai);
  await generate();
  await idle();
  const { id, highlights } = (await get()).report;
  const edit = { headline: 'Mine', highlights: [{ itemId: highlights[0].itemId, text: '' }] };
  const { body } = await call('PATCH', `/reports/${id}`, edit);
  expect(body.report).toMatchObject({ headline: 'Mine', highlights: [], learned: 'I learned a thing.', edited: true });
  expect(await generate()).toMatchObject({ status: 409, body: { error: { code: 'edited' } } });
  expect(ai.calls).toBe(1);
  expect((await get()).report.headline).toBe('Mine');

  await generate({ replaceEdits: true });
  await idle();
  expect((await get()).report).toMatchObject({ headline: 'I built things.', edited: false });
});

test('text edited while the AI writes is kept', async () => {
  await start(ai);
  await generate();
  await idle();
  const { id } = (await get()).report;
  ai.onReport = async (input) => {
    await call('PATCH', `/reports/${id}`, { headline: 'Mine' });
    return reportReply(input, 'New');
  };
  await generate();
  await vi.waitFor(async () => expect((await get()).writing.state).toBe('failed'));
  expect(await get()).toMatchObject({ report: { headline: 'Mine' }, writing: { reason: expect.stringContaining('kept') } });
});

test('a running evdnt and an AI problem are explained, and it can be tried again', async () => {
  let isBusy = true;
  await start(ai, async () => {
    if (isBusy) throw new Error('evdnt is already running.');
    return release;
  });
  const reason = () => vi.waitFor(async () => {
    const { writing } = await get();
    expect(writing.state).toBe('failed');
    return writing.reason;
  });
  await generate();
  expect(await reason()).toBe('evdnt is already running.');
  expect(ai.calls).toBe(0);
  isBusy = false;
  ai.onReport = () => ({ status: 'unavailable', cause: 'timeout', reason: 'Too slow' });
  await generate();
  await vi.waitFor(async () => expect(await reason()).toBe('Too slow'));
  ai.onReport = reportReply;
  await generate();
  await idle();
  expect((await get()).report).not.toBeNull();
});

test('without an AI the request is saved for the laptop', async () => {
  await start(undefined);
  expect((await generate()).body.writing).toEqual({ state: 'requested' });
  expect((await generate()).body.writing).toEqual({ state: 'requested' });
});

test('nothing is written without entries, and hidden entries take their report along', async () => {
  await start(ai);
  expect((await call('POST', '/reports/month/generate', { date: '2026-10-05' })).status).toBe(400);
  await generate();
  await idle();
  await database.db.update(workItems).set({ hidden: true });
  expect(await get()).toMatchObject({ items: 0, report: null });
  expect((await call('GET', '/search?q=november')).body.reports).toEqual([]);
  expect(ai.calls).toBe(1);
});
