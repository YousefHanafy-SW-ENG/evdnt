import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { joinProjects } from '../src/daily/join';
import {
  commits, days, listMeta, loadPeriodWork, meta, metaKeys, openDatabase, projects, reports, workItems, type Database,
} from '../src/index';
import { createHome } from './daily-setup';

let home: ReturnType<typeof createHome>;
let db: Database;
const MARCH = { period: 'month', start: '2026-03-01' } as const;
type Row = typeof projects.$inferSelect;

beforeEach(async () => {
  home = createHome();
  db = await openDatabase();
});
afterEach(() => {
  db.$client.close();
  vi.unstubAllEnvs();
  home.remove();
});

/** Two projects with one common day, one common commit, and one day and commit of their own. */
async function twoProjects(over: Partial<typeof projects.$inferInsert> = {}): Promise<[Row, Row]> {
  const add = async (repoKey: string, at: string, more: object = {}) =>
    (await db.insert(projects).values({ name: 'shop', repoKey, createdAt: new Date(at), ...more }).returning())[0]!;
  const old = await add('/home/shop', '2026-03-01');
  const recent = await add('github.com/me/shop', '2026-03-05', over);
  for (const [project, own] of [[old, '2026-03-02'], [recent, '2026-03-06']] as const) {
    for (const date of [own, '2026-03-04']) {
      const [day] = await db.insert(days).values({ date, projectId: project.id, summaryMd: `${project.repoKey} ${date}` }).returning();
      const row = { title: `${project.repoKey} ${date}`, type: 'Feature', firstDate: date, lastDate: date };
      await db.insert(workItems).values({ ...row, projectId: project.id, dayId: day!.id });
      const numbers = { filesChanged: 1, insertions: 1, deletions: 1 };
      const sha = date === own ? own : 'common';
      await db.insert(commits).values({ projectId: project.id, sha, committedAt: new Date(date), message: 'x', ...numbers });
      await db.insert(meta).values({ key: metaKeys.saved(date, project.id), value: `hash ${own}` });
    }
  }
  return [old, recent];
}

test('the older project gets everything, once', async () => {
  const [old, recent] = await twoProjects();
  const before = await db.select().from(workItems).orderBy(workItems.id);
  await joinProjects(db, recent, old, 'github.com/me/shop');
  expect(await db.select().from(projects)).toEqual([{ ...old, repoKey: 'github.com/me/shop' }]);
  expect((await db.select().from(commits)).map((c) => c.sha).sort()).toEqual(['2026-03-02', '2026-03-06', 'common']);
  const list = await db.select().from(days).orderBy(days.date);
  expect(list.map((d) => d.date)).toEqual(['2026-03-02', '2026-03-04', '2026-03-06']);
  expect(list[1]!.summaryMd).toBe('/home/shop 2026-03-04\n\ngithub.com/me/shop 2026-03-04');
  const after = await db.select().from(workItems).orderBy(workItems.id);
  expect(after.map((i) => [i.id, i.title])).toEqual(before.map((i) => [i.id, i.title]));
  for (const { projectId, dayId, firstDate } of after) {
    expect([projectId, dayId]).toEqual([old.id, list.find((d) => d.date === firstDate)!.id]);
  }
  // The common day is written again when a run gets to it; the others are finished.
  expect([...(await listMeta(db, 'saved:')).keys()].sort()).toEqual(
    ['2026-03-02', '2026-03-06'].map((date) => metaKeys.saved(date, old.id)),
  );
});

test('a report that was up to date still is', async () => {
  const [old, recent] = await twoProjects();
  const { hash } = await loadPeriodWork(db, MARCH);
  await db.insert(reports).values({ period: 'month', periodStart: MARCH.start, sourceHash: hash });
  await db.insert(reports).values({ period: 'year', periodStart: '2026-01-01', sourceHash: 'outdated' });
  await joinProjects(db, old, recent, 'github.com/me/shop');
  const [month, year] = await db.select().from(reports).orderBy(reports.period);
  expect(month!.sourceHash).toBe((await loadPeriodWork(db, MARCH)).hash);
  expect(year!.sourceHash).toBe('outdated');
});

test('settings of either project are kept', async () => {
  const [old, recent] = await twoProjects({ name: 'Webshop', client: 'Acme', hidden: true });
  await joinProjects(db, old, recent, 'github.com/me/shop');
  expect(await db.select().from(projects)).toMatchObject([{ id: old.id, name: 'Webshop', client: 'Acme', hidden: true }]);
});

test('a failure leaves both projects as they were', async () => {
  const [old, recent] = await twoProjects();
  await db.insert(projects).values({ name: 'x', repoKey: 'taken' });
  const read = async () => [await db.select().from(projects), await db.select().from(commits), await db.select().from(days)];
  const before = await read();
  await expect(joinProjects(db, old, recent, 'taken')).rejects.toThrow();
  expect(await read()).toEqual(before);
});
