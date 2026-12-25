import { cpSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  commits, days, loadPeriodWork, meta, openDatabase, parseParts, projects, reports, runDaily, sessions, workItems,
  type DailyEvent, type Database,
} from '../src/index';
import { createHome, item, mockAi } from './daily-setup';

let home: ReturnType<typeof createHome>;
let ai: ReturnType<typeof mockAi>;
let warnings: string[];
const AT = '2026-03-10 08:00';
const NEW = 'https://github.com/me/shop.git';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  home = createHome();
  ai = mockAi();
  setNow('2026-03-10 18:00');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  home.remove();
});

const setNow = (at: string) => vi.setSystemTime(new Date(at.replace(' ', 'T')));
/** Returns the number of AI calls for days. */
async function run() {
  const events: DailyEvent[] = [];
  const count = () => ai.dayInputs.length + ai.mergeInputs.length;
  const before = count();
  await runDaily({ provider: ai, onEvent: (e) => events.push(e) });
  warnings = events.flatMap((e) => (e.type === 'warning' ? [e.text] : []));
  return count() - before;
}
async function withDb<T>(use: (db: Database) => Promise<T>): Promise<T> {
  const db = await openDatabase();
  try {
    return await use(db);
  } finally {
    db.$client.close();
  }
}
const read = <T extends typeof projects | typeof sessions | typeof commits | typeof days | typeof workItems | typeof reports>(table: T) =>
  withDb(async (db) => (await db.select().from(table as typeof projects)) as unknown as T['$inferSelect'][]);
const keys = async () => (await read(projects)).map((p) => p.repoKey).sort();
const everything = () =>
  withDb(async (db) => {
    const tables = [projects, sessions, commits, days, workItems, reports, meta];
    const rows = await Promise.all(tables.map((t) => db.select().from(t)));
    return rows.map((list) => list.filter((r) => !('key' in r && r.key.startsWith('last_run_at:'))));
  });
/** The second run must find nothing to do. */
async function expectStable() {
  const before = await everything();
  expect(await run()).toBe(0);
  expect(await everything()).toEqual(before);
}
const commit = (repo: string, message: string, at = AT) =>
  home.git(repo, at, 'commit', '-q', '--allow-empty', '-m', message);
const setRemote = (repo: string, url: string, how = 'add') => home.git(repo, AT, 'remote', how, 'origin', url);
function newRepo(repo: string, message = `Start ${repo}`) {
  home.git(repo, AT, 'init', '-q');
  commit(repo, message);
}
const work = (session: string, repo: string, at = '2026-03-10 10:00') => home.prompt(session, repo, at, `work ${session}`);

describe('one folder', () => {
  test('a first remote keeps the project, its settings, entries and reports', async () => {
    newRepo('shop');
    work('a', 'shop');
    await run();
    await withDb(async (db) => {
      await db.update(projects).set({ name: 'My shop', client: 'Acme' });
      await db.insert(reports).values({ period: 'month', periodStart: '2026-03-01', headline: 'Mine', edited: true });
    });
    const before = await everything();
    setRemote('shop', 'git@github.com:Me/Shop.git');
    expect(await run()).toBe(0);
    const after = await everything();
    expect(after[0]).toEqual([{ ...before[0]![0], repoKey: 'github.com/me/shop' }]);
    expect(after.slice(1, 6)).toEqual(before.slice(1, 6));
    await expectStable();
  });

  test('a hidden project stays hidden, and nothing of it is read', async () => {
    newRepo('shop');
    work('a', 'shop');
    await run();
    await withDb((db) => db.update(projects).set({ hidden: true }));
    setRemote('shop', NEW);
    work('b', 'shop', '2026-03-10 12:00');
    expect(await run()).toBe(0);
    expect(await read(projects)).toMatchObject([{ hidden: true, repoKey: 'github.com/me/shop' }]);
    expect(await read(sessions)).toHaveLength(1);
  });

  test('a changed address keeps the project, and SSH or HTTPS makes no difference', async () => {
    newRepo('shop');
    setRemote('shop', 'git@github.com:old/shop.git');
    work('a', 'shop');
    await run();
    const [project] = await read(projects);
    setRemote('shop', 'https://github.com/old/shop', 'set-url');
    await expectStable();
    setRemote('shop', 'ssh://git@github.com/me/store.git', 'set-url');
    expect(await run()).toBe(0);
    expect(await read(projects)).toEqual([{ ...project, repoKey: 'github.com/me/store' }]);
    // And back again, or without any remote.
    setRemote('shop', 'https://github.com/old/shop', 'set-url');
    await run();
    expect(await read(projects)).toEqual([project]);
    home.git('shop', AT, 'remote', 'remove', 'origin');
    await run();
    expect(await read(projects)).toEqual([project]);
    await expectStable();
  });

  test('a rebase before the first remote does not hide that it is the same repo', async () => {
    newRepo('shop');
    work('a', 'shop');
    await run();
    home.git('shop', '2026-03-10 09:00', 'commit', '-q', '--amend', '--allow-empty', '--no-edit', '--author=Me <me@example.com>', `--date=${new Date(AT.replace(' ', 'T')).toISOString()}`, '-m', 'Start shop\n\nMore');
    setRemote('shop', NEW);
    await run();
    expect(await keys()).toEqual(['github.com/me/shop']);
    expect(await read(commits)).toHaveLength(1);
  });

  test.each([
    ['with a remote', NEW, ['HOME/shop', 'github.com/me/shop']],
    ['without one', undefined, ['HOME/shop', 'HOME/shop#ID']],
  ])('a folder reused for another repo is a new project (%s)', async (_name, remote, expected) => {
    newRepo('shop', 'Old repo');
    work('a', 'shop');
    await run();
    const [old] = await read(projects);
    const entries = await read(workItems);
    rmSync(join(home.home, 'shop'), { recursive: true });
    newRepo('shop', 'Another repo');
    if (remote) setRemote('shop', remote);
    setNow('2026-03-11 18:00');
    work('b', 'shop', '2026-03-11 10:00');
    // The old session is read again, because its day is the day of the last run.
    rmSync(join(home.home, home.transcript('a')));
    await run();
    const list = await read(projects);
    const plain = (key: string) => key.replace(home.home, 'HOME').replace(old!.id.slice(-8), 'ID');
    expect(list.map((p) => plain(p.repoKey)).sort()).toEqual(expected);
    const mine = (id: string) => (list.find((p) => p.id === id)!.id === old!.id ? 'old' : 'new');
    expect((await read(sessions)).map((s) => [s.externalId, mine(s.projectId)]).sort()).toEqual([['a', 'old'], ['b', 'new']]);
    expect(await read(workItems)).toEqual(expect.arrayContaining(entries));
    await expectStable();
  });

  test('two repos that take turns in one folder stay two projects', async () => {
    const swap = (from: string, to: string) => renameSync(join(home.home, from), join(home.home, to));
    newRepo('other', 'Second');
    newRepo('shop', 'First');
    work('a', 'shop');
    await run();
    for (let i = 0; i < 2; i++) {
      swap('shop', 'aside');
      swap('other', 'shop');
      swap('aside', 'other');
      work(`s${i}`, 'shop', `2026-03-10 1${i + 1}:00`);
      await run();
    }
    expect(await read(projects)).toHaveLength(2);
  });
});

describe('two copies on this laptop', () => {
  const copy = (from: string, to: string) => cpSync(join(home.home, from), join(home.home, to), { recursive: true });

  test('with one address they are one project, also when only one copy gets the new address', async () => {
    newRepo('shop');
    setRemote('shop', 'git@github.com:old/shop.git');
    copy('shop', 'shop-2');
    work('a', 'shop');
    work('b', 'shop-2', '2026-03-10 11:00');
    await run();
    const [project] = await read(projects);
    setRemote('shop', NEW, 'set-url');
    commit('shop', 'Only here', '2026-03-10 12:00');
    await run();
    expect(await read(projects)).toEqual([{ ...project, repoKey: 'github.com/me/shop' }]);
    await expectStable();
    setRemote('shop-2', NEW, 'set-url');
    expect(await run()).toBe(0);
    expect(await keys()).toEqual(['github.com/me/shop']);
    // A new copy with the old address, which GitHub still accepts.
    copy('shop', 'shop-3');
    setRemote('shop-3', 'git@github.com:old/shop.git', 'set-url');
    work('c', 'shop-3', '2026-03-10 13:00');
    await run();
    expect(await keys()).toEqual(['github.com/me/shop']);
    await expectStable();
  });

  test('the old address on another repo is another project', async () => {
    newRepo('shop');
    setRemote('shop', 'git@github.com:me/a.git');
    copy('shop', 'shop-2');
    work('a', 'shop');
    work('b', 'shop-2');
    await run();
    setRemote('shop', 'git@github.com:me/b.git', 'set-url');
    await run();
    newRepo('fresh', 'Not the shop');
    setRemote('fresh', 'git@github.com:me/a.git');
    work('c', 'fresh', '2026-03-10 12:00');
    await run();
    expect(await keys()).toEqual(['github.com/me/a', 'github.com/me/b']);
    const fresh = (await read(projects)).find((p) => p.repoKey.endsWith('/a'))!;
    const of = async (id: string) => (await read(sessions)).find((s) => s.externalId === id)!.projectId;
    expect([await of('c') === fresh.id, await of('b') === fresh.id]).toEqual([true, false]);
    await expectStable();
  });

  test('two projects that turn out to be one repo are joined without doubles or losses', async () => {
    newRepo('shop');
    copy('shop', 'shop-2');
    commit('shop', 'In the first', '2026-03-09 09:00');
    commit('shop-2', 'In the second', '2026-03-08 09:00');
    work('a', 'shop', '2026-03-09 10:00');
    work('a', 'shop');
    work('b', 'shop-2', '2026-03-10 11:00');
    ai.onDay = (input) => [item(input.includes('shop-2') ? 'Second' : 'First')];
    await run();
    expect(await read(projects)).toHaveLength(2);
    expect(await read(commits)).toHaveLength(4);
    const [first, second] = [...(await read(projects))].sort((a, b) => a.name.localeCompare(b.name));
    await withDb(async (db) => {
      await db.update(projects).set({ client: 'Acme', name: 'Webshop' }).where(eq(projects.id, second!.id));
      await db.update(workItems).set({ star: true });
      const { hash } = await loadPeriodWork(db, { period: 'month', start: '2026-03-01' });
      const [entry] = await db.select().from(workItems).where(eq(workItems.projectId, second!.id));
      const highlights = [{ itemId: entry!.id, projectId: second!.id, title: 'Second', text: 'x' }];
      await db.insert(reports).values({ period: 'month', periodStart: '2026-03-01', headline: 'Mine', edited: true, highlights, sourceHash: hash });
    });
    const entries = await read(workItems);

    setRemote('shop', NEW);
    setRemote('shop-2', 'git@github.com:me/shop.git');
    ai.onDay = () => [item('Whole day')];
    await run();
    const [project, ...others] = await read(projects);
    expect(others).toEqual([]);
    expect(project).toMatchObject({ name: 'Webshop', client: 'Acme', repoKey: 'github.com/me/shop' });
    expect([first!.id, second!.id]).toContain(project!.id);
    expect(warnings).toContainEqual(expect.stringContaining('evdnt joined them'));
    expect((await read(commits)).map((c) => c.message).sort()).toEqual(['In the first', 'In the second', 'Start shop']);
    const list = await read(sessions);
    expect(list.map((s) => s.externalId).sort()).toEqual(['a', 'b']);
    for (const row of [...list, ...(await read(commits)), ...(await read(days)), ...(await read(workItems))]) {
      expect(row.projectId).toBe(project!.id);
    }
    for (const part of list.flatMap((s) => Object.values(parseParts(s.extractText)))) expect(part.projectId).toBe(project!.id);
    const dates = (await read(days)).map((d) => d.date);
    expect(new Set(dates).size).toBe(dates.length);
    for (const { id, title, whatIDid } of entries) {
      expect(await read(workItems)).toContainEqual(expect.objectContaining({ id, title, whatIDid, star: true }));
    }
    expect(await read(reports)).toMatchObject([{ headline: 'Mine', edited: true, highlights: [{ projectId: project!.id }] }]);
    await expectStable();
  });
});

test.each([
  ['starred', { star: true }],
  ['edited', { editedFields: ['title'] }],
  ['hidden', { hidden: true }],
  ['used', { usedInInterview: true }],
])('a %s entry stays exactly as it is when its session moves to another project', async (_name, set) => {
  newRepo('shop');
  home.prompt('old', '', '2026-03-09 10:00', 'yesterday');
  home.prompt('a', '', '2026-03-10 10:00', 'start');
  ai.onDay = (input) => [item(input.includes('yesterday') ? 'Mine' : 'Part two')];
  ai.onMerge = () => [{ existing: 1, new: [1], combined: item('Mine, both days') }];
  await run();
  await withDb((db) => db.update(workItems).set(set));
  const before = await read(workItems);
  expect(before).toMatchObject([{ title: 'Mine, both days', lastDate: '2026-03-10' }]);
  home.edit('a', '', '2026-03-10 11:00', 'shop/a.ts');
  ai.onMerge = () => [];
  await run();
  expect(await read(workItems)).toContainEqual(before[0]);
  await expectStable();
});
