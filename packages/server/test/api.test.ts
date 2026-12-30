import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { days, meta, projects, reports, sessions, workItems } from '@evdnt/core';
import { mockAi } from '../../core/test/daily-setup';
import { createServer } from '../src/server';
import { addCommit, addProject, createDatabase } from './setup';

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: FastifyInstance;
let errors: string[];
let shop: Awaited<ReturnType<typeof addProject>>;
let api: Awaited<ReturnType<typeof addProject>>;
let secret: Awaited<ReturnType<typeof addProject>>;

const call = async (method: 'GET' | 'PATCH' | 'POST', url: string, payload?: object) => {
  const headers = { host: 'localhost:4000' };
  const reply = await app.inject({ method, url: `/api${url}`, headers, payload });
  return { status: reply.statusCode, body: reply.json() };
};
const get = async (url: string) => (await call('GET', url)).body;
const titles = (list: { title: string }[]) => list.map((i) => i.title);

beforeEach(async () => {
  database = await createDatabase();
  const { db } = database;
  shop = await addProject(db, 'shop', [
    { title: 'Cart', lastDate: '2026-12-02', firstDate: '2026-11-30', star: true, tech: ['Node.js'], skills: ['Debugging'] },
    { title: 'Login', lastDate: '2026-12-02', type: 'Bug fix', tech: ['node.js', 'React'], resumeBullet: 'Saved 100% of carts' },
    { title: 'Hidden entry', lastDate: '2026-12-09', hidden: true, star: true, tech: ['Cobol'] },
  ]);
  secret = await addProject(db, 'secret', [{ title: 'Secret work', lastDate: '2026-12-20', tech: ['Cobol'] }], { hidden: true });
  api = await addProject(db, 'api', [{ title: 'Queue', lastDate: '2026-12-08', tech: ['Node.js'] }], { client: 'Acme' });
  await addCommit(db, shop.id, '2026-12-02T10:00:00');
  await addCommit(db, shop.id, '2026-11-30T10:00:00');
  await addCommit(db, secret.id, '2026-12-20T10:00:00');
  errors = [];
  app = await createServer({ db, ai: mockAi(), onError: (message) => errors.push(message) });
});
afterEach(async () => {
  await app.close();
  database.remove();
});

test('the Timeline gets one month with its strip, days, filter and totals', async () => {
  await database.db.insert(meta).values([
    { key: `unfinished:2026-12-08:${api.id}`, value: 'Usage limit' },
    { key: `unfinished:2026-12-20:${secret.id}`, value: 'x' },
    { key: 'last_run_at:a:/x', value: '2026-12-08T10:00:00.000Z' },
    { key: 'last_run_at:b:/x', value: '2026-12-09T10:00:00.000Z' },
  ]);
  const body = await get('/days');
  // 9 December stays: work was done, although its only entry is hidden.
  expect(body).toMatchObject({ month: '2026-12', totals: { items: 3, activeDays: 3 } });
  expect(body.strip).toEqual([
    { date: '2026-12-02', items: 2, stars: 1, projects: [shop.id, shop.id] },
    { date: '2026-12-08', items: 1, stars: 0, projects: [api.id] },
    { date: '2026-12-09', items: 0, stars: 0, projects: [] },
  ]);
  expect(body.days.map((d: { date: string }) => d.date)).toEqual(['2026-12-09', '2026-12-08', '2026-12-02']);
  expect(body.days[1].projects).toEqual([
    { project: { id: api.id, name: 'api', color: 2 }, summary: 'api 2026-12-08', commits: 0, unfinished: 'Usage limit' },
  ]);
  expect(titles(body.days[2].items).sort()).toEqual(['Cart', 'Login']);
  expect(body.months).toEqual([
    { month: '2026-12', items: 3, activeDays: 3 },
    { month: '2026-11', items: 0, activeDays: 1 },
  ]);
  expect(body.projects.map((p: { name: string }) => p.name)).toEqual(['shop', 'api']);
  // November has a day but no entry; React is new, and Node.js was used in November already.
  expect(body.numbers).toEqual({ lastMonth: { month: '2026-11', items: 0, projects: [] }, streak: 1, newTech: ['React'] });

  expect((await get(`/days?project=${api.id}`)).totals).toEqual({ items: 1, activeDays: 1 });
  expect((await get('/days?month=2026-11')).days).toHaveLength(1);
  expect((await get('/days/2026-12-02')).projects[0].commits).toBe(1);
  expect((await call('GET', '/days/2026-12-20')).status).toBe(404);
  expect(await get('/status')).toMatchObject({ lastRunAt: '2026-12-09T10:00:00.000Z', unfinishedDays: 1 });
});

test('the Timeline lists the entries of every tool together, each with its tool', async () => {
  const { db } = database;
  await db.update(workItems).set({ tool: 'claude_code' }).where(eq(workItems.title, 'Cart'));
  await db.update(workItems).set({ tool: 'codex' }).where(eq(workItems.title, 'Login'));
  const body = await get('/days');
  expect(body.days[2].items.map((i: { title: string; tool: string | null }) => [i.title, i.tool]).sort()).toEqual([
    ['Cart', 'claude_code'],
    ['Login', 'codex'],
  ]);
  expect((await call('GET', '/days?tool=codex')).status).toBe(400);
});

test('the status lists each tool with sessions, and how many of its days wait and why', async () => {
  const { db } = database;
  const session = (externalId: string, source: 'claude_code' | 'codex') => ({
    projectId: shop.id,
    source,
    externalId,
    account: 'personal',
    machine: 'laptop',
    startedAt: new Date(),
    endedAt: new Date(),
    promptCount: 1,
    extractText: '{}',
  });
  await db.insert(sessions).values([session('a', 'claude_code'), session('b', 'codex')]);
  await db.insert(meta).values([
    { key: `unfinished:2026-12-08:${api.id}:codex`, value: 'Codex CLI is not signed in. Run codex login.' },
    { key: `unfinished:2026-12-09:${shop.id}:codex`, value: 'Codex CLI is not signed in. Run codex login.' },
    { key: `unfinished:2026-12-20:${secret.id}:codex`, value: 'hidden project' },
  ]);
  expect((await get('/status')).tools).toEqual([
    { tool: 'claude_code', waitingDays: 0, reason: null },
    { tool: 'codex', waitingDays: 2, reason: 'Codex CLI is not signed in. Run codex login.' },
  ]);
});

test('an entry moves to another project on the same day, and that project gets the day', async () => {
  const id = shop.ids['Login']!;
  expect((await call('PATCH', `/items/${id}`, { projectId: api.id })).status).toBe(200);
  const item = (await get(`/items/${id}`));
  expect(item).toMatchObject({ project: { id: api.id }, lastDate: '2026-12-02', editedFields: [] });
  expect((await get('/days/2026-12-02')).projects.map((p: { project: { name: string } }) => p.project.name).sort()).toEqual(['api', 'shop']);
  expect((await call('PATCH', `/items/${id}`, { projectId: '019b0000-0000-7000-8000-000000000000' })).status).toBe(404);
});

test('a free weekend does not end a row of work days, and a lost weekday does', async () => {
  await addProject(database.db, 'blog', [
    { title: 'Thursday', lastDate: '2026-12-03' },
    { title: 'Friday', lastDate: '2026-12-04' },
    { title: 'Monday', lastDate: '2026-12-07' },
  ]);
  // Wednesday 2 to Tuesday 8 December, over the weekend of 5 and 6 December.
  expect((await get('/days?month=2026-12')).numbers.streak).toBe(5);
  await database.db.update(workItems).set({ hidden: true }).where(eq(workItems.title, 'Thursday'));
  expect((await get('/days?month=2026-12')).numbers.streak).toBe(3);
});

test('an empty log gives empty replies', async () => {
  const { db } = database;
  await db.delete(workItems);
  await db.run('delete from commits');
  await db.run('delete from days');
  await db.delete(projects);
  expect(await get('/days')).toMatchObject({ month: null, days: [], months: [] });
  expect(await get('/items')).toEqual({ items: [] });
  expect(await get('/projects')).toEqual({ month: null, projects: [] });
  expect(await get('/reports')).toMatchObject({ period: 'month', items: 0, report: null, previous: null, after: null });
  expect(await get('/stats')).toMatchObject({ totals: { items: 0, firstDate: null }, busiestWeekdays: [], years: [], year: null });
  expect(await get('/status')).toEqual({ lastRunAt: null, unfinishedDays: 0, isAddingOlder: false, revision: '0-0-0-0', tools: [] });
});

test('entries from commits are apart from the days', async () => {
  const { db } = database;
  const more = [
    { title: 'Old cart', firstDate: '2026-10-05', lastDate: '2026-10-05', fromCommits: true },
    { title: 'Old login', lastDate: '2026-10-20', fromCommits: true },
    { title: 'Hidden old', lastDate: '2026-10-21', fromCommits: true, hidden: true },
    { title: 'Session', lastDate: '2026-10-25' },
    // On the same day as an entry from a session.
    { title: 'Old search', lastDate: '2026-10-25', fromCommits: true },
  ];
  await addProject(db, 'old', more);
  // evdnt writes no summary for a day that only has commits.
  for (const date of ['2026-10-05', '2026-10-20', '2026-10-21']) await db.update(days).set({ summaryMd: '' }).where(eq(days.date, date));
  const body = await get('/days?month=2026-10');
  expect(body.days.map((d: { date: string; items: { title: string }[] }) => [d.date, titles(d.items)])).toEqual([['2026-10-25', ['Session']]]);
  expect(titles(body.fromCommits)).toEqual(['Old search', 'Old login', 'Old cart']);
  expect(body.totals.items).toBe(4);
  expect((await get('/days?month=2026-12')).fromCommits).toEqual([]);
});

test('the status says when older work is being added, and when something changed', async () => {
  const { db } = database;
  const mark = async (pid: number, minutesAgo: number) => {
    const value = JSON.stringify({ pid, at: Date.now() - minutesAgo * 60_000 });
    await db.insert(meta).values({ key: 'older_work:a', value }).onConflictDoUpdate({ target: meta.key, set: { value } });
    return (await get('/status')).isAddingOlder;
  };
  expect(await mark(process.pid, 1)).toBe(true);
  // Stopped with Ctrl+C, or a process that got the same number much later.
  expect(await mark(2 ** 30, 1)).toBe(false);
  expect(await mark(process.pid, 90)).toBe(false);

  const { revision } = await get('/status');
  expect((await get('/status')).revision).toBe(revision);
  await addProject(db, 'more', [{ title: 'New', lastDate: '2026-10-01' }]);
  expect((await get('/status')).revision).not.toBe(revision);
});

test('entries can be filtered, newest first', async () => {
  expect(titles((await get('/items')).items)[0]).toBe('Queue');
  expect((await get('/items')).items).toHaveLength(3);
  expect(titles((await get('/items?tech=NODE.JS&star=true')).items)).toEqual(['Cart']);
  expect(titles((await get('/items?star=false')).items).sort()).toEqual(['Login', 'Queue']);
  expect(titles((await get('/items?skill=debugging')).items)).toEqual(['Cart']);
  expect(titles((await get(`/items?project=${api.id}`)).items)).toEqual(['Queue']);
  // evdnt does not know which commit belongs to which entry, so it does not claim a number.
  expect(await get(`/items/${shop.ids.Cart}`)).not.toHaveProperty('commits');
});

test('hidden entries and projects are in no list, and can be unhidden', async () => {
  const everything = [
    '/days', '/days?month=2026-12', '/items', '/items?tech=cobol', '/projects', '/stats',
    '/search?q=hidden', '/search?q=secret', '/search?q=cobol',
  ];
  for (const url of everything) {
    expect(JSON.stringify(await get(url)), url).not.toMatch(/Hidden entry|secret|cobol/i);
  }
  expect(titles((await get('/items?hidden=true')).items)).toEqual(['Hidden entry']);
  const { projects: hidden } = await get('/projects?hidden=true');
  expect(hidden).toMatchObject([{ name: 'secret', totals: { items: 1 }, latest: { title: 'Secret work' } }]);

  await call('PATCH', `/items/${shop.ids['Hidden entry']}`, { hidden: false });
  const { status, body } = await call('PATCH', `/projects/${secret.id}`, { hidden: false });
  expect([status, body.hidden]).toEqual([200, false]);
  expect(titles((await get('/items')).items)).toEqual(expect.arrayContaining(['Hidden entry', 'Secret work']));
});

test('an edit is saved and listed in edited_fields; toggles and equal values are not', async () => {
  const url = `/items/${shop.ids.Login}`;
  const { status, body } = await call('PATCH', url, { title: ' New ', type: 'Bug fix', tech: ['Vue', 'Vue'], star: true });
  expect(status).toBe(200);
  expect(body).toMatchObject({ title: 'New', tech: ['Vue'], star: true, editedFields: ['title', 'tech'] });
  // At the same time: neither edit may lose the other.
  await Promise.all([call('PATCH', url, { problem: 'P' }), call('PATCH', url, { result: 'R' }), call('PATCH', url, { title: 'T' })]);
  const [row] = await database.db.select().from(workItems).where(eq(workItems.id, shop.ids.Login!));
  expect(row).toMatchObject({ title: 'T', problem: 'P', result: 'R', editedFields: ['title', 'tech', 'problem', 'result'] });
});

test('secrets typed by hand are redacted', async () => {
  const { body } = await call('PATCH', `/items/${shop.ids.Login}`, { result: 'Mail jane.doe@acme.com now' });
  expect(body.result).not.toContain('jane.doe');
});

test('only editable fields with valid values are accepted', async () => {
  const url = `/items/${shop.ids.Login}`;
  const bad = [
    {}, { id: 'x' }, { editedFields: [] }, { firstDate: '2026-01-01' }, { projectId: 'shop' }, { title: ' ' },
    { title: 1 }, { type: 'Party' }, { tech: 'Vue' }, { star: 'yes' }, { title: 'ok', commits: 4 },
  ];
  for (const patch of bad) {
    const { status, body } = await call('PATCH', url, patch);
    expect([status, body.error.code], JSON.stringify(patch)).toEqual([400, 'bad_request']);
  }
  expect((await call('PATCH', `/projects/${api.id}`, { repoKey: 'x' })).status).toBe(400);
  expect((await call('PATCH', '/items/019b0000-0000-7000-8000-000000000000', { star: true })).status).toBe(404);
  for (const query of ['/days?month=2026-13', '/days/2026-02-30', '/items/abc', '/items?star=1', '/items?foo=1', '/items?tech=a&tech=b', '/search', '/search?q=%20', '/stats?x=1']) {
    expect((await call('GET', query)).status, query).toBe(400);
  }
});

test('projects have month counts and can be renamed', async () => {
  const { month, projects: list } = await get('/projects');
  expect(month).toBe('2026-12');
  expect(list).toMatchObject([
    { name: 'api', client: 'Acme', totals: { items: 1 }, months: [{ month: '2026-12', items: 1 }], latest: { title: 'Queue' } },
    { name: 'shop', totals: { items: 2 }, months: [{ month: '2026-12', items: 2 }, { month: '2026-11', items: 0 }] },
  ]);
  const { body } = await call('PATCH', `/projects/${api.id}`, { name: 'API', client: '' });
  expect(body).toMatchObject({ name: 'API', client: null, color: 2 });
});

test('stats count every entry once per name', async () => {
  const body = await get('/stats');
  expect(body.totals).toEqual({ items: 3, activeDays: 4, stars: 1, firstDate: '2026-11-30' });
  expect(body.byType).toEqual([{ name: 'Feature', items: 2 }, { name: 'Bug fix', items: 1 }]);
  expect(body.byTech).toEqual([{ name: 'Node.js', items: 3 }, { name: 'React', items: 1 }]);
  expect(body.byProject.map((p: { items: number }) => p.items)).toEqual([2, 1]);
  // Nine days are too few to speak of a busiest weekday.
  expect(body.busiestWeekdays).toEqual([]);
});

test('stats give one year by month, the newest by default, with a block per entry', async () => {
  const { db } = database;
  const old = await addProject(db, 'old', [{ title: 'Then', lastDate: '2025-03-04', type: 'Refactor' }]);
  const body = await get('/stats');
  expect(body.years).toEqual(['2026', '2025']);
  expect(body.year).toMatchObject({ year: '2026', items: 3 });
  expect(body.year.months).toHaveLength(12);
  expect(body.year.months[11]).toEqual({ month: '2026-12', projects: [shop.id, shop.id, api.id] });
  const before = (await get('/stats?year=2025')).year;
  expect(before).toMatchObject({ year: '2025', items: 1, byType: [{ name: 'Refactor', items: 1 }] });
  expect(before.months[2]).toEqual({ month: '2025-03', projects: [old.id] });
  expect((await call('GET', '/stats?year=26')).status).toBe(400);
});

test('the busiest weekday needs two weeks of work, and can be shared', async () => {
  const { db } = database;
  // 30 November to 13 December is 14 days. Wednesday has two entries.
  const late = await addProject(db, 'late', [{ title: 'A', lastDate: '2026-12-13' }]);
  expect((await get('/stats')).busiestWeekdays).toEqual([3]);
  await addProject(db, 'more', [{ title: 'B', lastDate: '2026-12-06' }]);
  expect((await get('/stats')).busiestWeekdays).toEqual([0, 3]);
  await call('PATCH', `/projects/${late.id}`, { hidden: true });
  expect((await get('/stats')).busiestWeekdays).toEqual([]);
});

test('search finds entries, projects, reports and screens', async () => {
  await database.db.insert(reports).values({ period: 'month', periodStart: '2026-12-01', headline: 'Good' });
  expect(await get('/search?q=acme')).toMatchObject({ projects: [{ name: 'api' }], items: [] });
  expect(titles((await get('/search?q=shop%20LOGIN')).items)).toEqual(['Login']);
  // `%` and `_` are plain text here.
  expect(titles((await get('/search?q=100%25')).items)).toEqual(['Login']);
  expect(titles((await get('/search?q=_')).items)).toEqual([]);
  expect(titles((await get('/search?q=december')).reports)).toEqual(['December 2026 report']);
  expect(titles((await get('/search?q=bullets')).screens)).toEqual(['Resume bullets']);
});

test('errors are clear and never show internals', async () => {
  const headers = { host: 'localhost', 'content-type': 'application/json' };
  const broken = await app.inject({ method: 'PATCH', url: `/api/items/${shop.ids.Login}`, headers, payload: '{' });
  expect([broken.statusCode, broken.json().error.code]).toEqual([400, 'bad_request']);
  expect((await call('GET', '/nothing')).body.error.code).toBe('not_found');

  database.db.$client.close();
  const { status, body } = await call('GET', '/items');
  expect([status, body.error.code]).toEqual([500, 'internal']);
  expect(Object.keys(body)).toEqual(['error']);
  expect(JSON.stringify(body)).not.toMatch(/select|closed|\.ts|\bat /i);
  expect(errors).toEqual([expect.stringContaining('GET /api/items failed')]);
});
