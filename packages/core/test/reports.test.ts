import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  findReport,
  loadPeriodWork,
  openDatabase,
  periodEnd,
  periodName,
  periodStart,
  projects,
  reportMarkdown,
  reports,
  reportVersion,
  requestReport,
  runDaily,
  workItems,
  writeReport,
  type DailyEvent,
  type Database,
  type ReportTarget,
} from '../src/index';
import { rangeText } from '../src/reports/periods';
import { createHome, entryIds, fail, item, mockAi, reportReply } from './daily-setup';

let home: ReturnType<typeof createHome>;
let ai: ReturnType<typeof mockAi>;
let events: DailyEvent[];

const setNow = (at: string) => vi.setSystemTime(new Date(at.replace(' ', 'T')));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  home = createHome();
  ai = mockAi();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  home.remove();
});

/** Runs evdnt and returns the names of the reports it asked the AI for. */
async function run() {
  events = [];
  const before = ai.reportInputs.length;
  await runDaily({ provider: ai, onEvent: (e) => events.push(e) });
  return ai.reportInputs.slice(before).map((input) => /Period: (.*) \(/.exec(input)![1]);
}
async function withDb<T>(use: (db: Database) => Promise<T>): Promise<T> {
  const db = await openDatabase();
  try {
    return await use(db);
  } finally {
    db.$client.close();
  }
}
const find = (target: ReportTarget) => withDb((db) => findReport(db, target));
const reportEvents = () => events.filter((e) => e.type === 'report');

const FEBRUARY: ReportTarget = { period: 'month', start: '2026-02-01' };
/** A first run on 26 February, with one entry in that month. */
async function logFebruary(title = 'Cart') {
  setNow('2026-02-26 18:00');
  home.prompt('feb', 'shop', '2026-02-26 10:00', 'x');
  ai.onDay = () => [item(title)];
  expect(await run()).toEqual([]);
}

test('periods start on Sunday, on the 1st and on 1 January', () => {
  expect(periodStart('week', '2026-12-25')).toBe('2026-12-20');
  expect(periodStart('week', '2026-12-20')).toBe('2026-12-20');
  expect(periodStart('week', '2027-01-01')).toBe('2026-12-27');
  expect(periodEnd({ period: 'week', start: '2026-12-27' })).toBe('2027-01-02');
  // The clocks change in New York on 8 March.
  expect(periodStart('week', '2026-03-14')).toBe('2026-03-08');
  expect(periodEnd({ period: 'month', start: '2028-02-01' })).toBe('2028-02-29');
  expect(periodEnd({ period: 'year', start: '2026-01-01' })).toBe('2026-12-31');
  expect(periodName({ period: 'week', start: '2026-12-20' })).toBe('Week of 20 December 2026');
  expect(rangeText('2026-12-01', '2026-12-22', '2026')).toBe('1 to 22 December');
  expect(rangeText('2026-11-29', '2026-12-05', '2026')).toBe('29 November to 5 December');
  expect(rangeText('2026-12-27', '2027-01-02', '2027')).toBe('27 December 2026 to 2 January 2027');
  expect(rangeText('2025-01-01', '2025-12-31', '2026')).toBe('1 January to 31 December 2025');
});

describe('a daily run', () => {
  test('writes the last finished periods that have entries, once', async () => {
    await logFebruary();
    setNow('2026-03-02 18:00');
    expect(await run()).toEqual(['Week of 22 February 2026', 'February 2026']);
    expect(reportEvents()).toEqual([
      { type: 'report', name: 'Week of 22 February 2026', status: 'written' },
      { type: 'report', name: 'February 2026', status: 'written' },
    ]);
    expect(await find(FEBRUARY)).toMatchObject({ headline: 'I built things.', edited: false, settled: true });
    const calls = ai.calls;
    expect(await run()).toEqual([]);
    expect(ai.calls).toBe(calls);
  });

  test('tries a failed report again, and the rest still finishes', async () => {
    await logFebruary();
    setNow('2026-03-02 18:00');
    home.prompt('mar', 'shop', '2026-03-02 10:00', 'y');
    ai.onReport = (input) => (input.includes('one week') ? fail('timeout', 'Too slow') : reportReply(input));
    expect(await run()).toHaveLength(2);
    expect(reportEvents()).toMatchObject([{ status: 'failed', reason: 'Too slow' }, { status: 'written' }]);
    ai.onReport = reportReply;
    expect(await run()).toEqual(['Week of 22 February 2026']);
  });

  test('does not ask for the next report after a usage limit', async () => {
    await logFebruary();
    setNow('2026-03-02 18:00');
    ai.onReport = () => fail('usage_limit', 'Limit reached');
    expect(await run()).toHaveLength(1);
    ai.onReport = reportReply;
    expect(await run()).toHaveLength(2);
  });

  test('a report from before the end is written once more after it', async () => {
    await logFebruary();
    await withDb((db) => db.insert(reports).values({ ...FEBRUARY, periodStart: FEBRUARY.start, headline: 'Early' }));
    expect(await run()).toEqual([]);
    setNow('2026-03-02 18:00');
    expect(await run()).toContain('February 2026');
    expect(await find(FEBRUARY)).toMatchObject({ headline: 'I built things.' });
    expect(await run()).toEqual([]);
  });

  test('an edited report is kept, and that is said once', async () => {
    await logFebruary();
    await withDb((db) =>
      db.insert(reports).values({ ...FEBRUARY, periodStart: FEBRUARY.start, headline: 'Mine', edited: true }),
    );
    setNow('2026-03-02 18:00');
    expect(await run()).toEqual(['Week of 22 February 2026']);
    expect(reportEvents()).toContainEqual({ type: 'report', name: 'February 2026', status: 'kept' });
    expect(await find(FEBRUARY)).toMatchObject({ headline: 'Mine', edited: true });
    await run();
    expect(reportEvents()).toEqual([]);
  });

  test('writes what the online dashboard asked for, and keeps text edited since', async () => {
    await logFebruary();
    const old = { headline: 'Mine', highlights: [], learned: '', next: '' };
    const replace = reportVersion(old);
    const ask = () => withDb((db) => db.transaction((tx) => requestReport(tx, { ...FEBRUARY, replace })));
    await withDb((db) =>
      db.insert(reports).values({ ...FEBRUARY, periodStart: FEBRUARY.start, ...old, headline: 'Later', edited: true }),
    );
    await ask();
    expect(await run()).toEqual(['February 2026']);
    expect(await find(FEBRUARY)).toMatchObject({ headline: 'Later', edited: true });

    await withDb((db) => db.update(reports).set(old));
    await ask();
    expect(await run()).toEqual(['February 2026']);
    expect(await find(FEBRUARY)).toMatchObject({ headline: 'I built things.', edited: false });
    expect(await run()).toEqual([]);
  });
});

describe('content', () => {
  test('uses edited text, and nothing hidden or from sessions', async () => {
    await logFebruary();
    await withDb(async (db) => {
      const [first] = await db.select().from(workItems);
      const row = { projectId: first!.projectId, dayId: first!.dayId, type: 'Feature', firstDate: '2026-02-03', lastDate: '2026-02-03' };
      await db.insert(workItems).values({ ...row, title: 'Hidden thing', hidden: true });
      const [secret] = await db.insert(projects).values({ name: 'secret', repoKey: 's', hidden: true }).returning();
      await db.insert(workItems).values({ ...row, projectId: secret!.id, title: 'Secret thing' });
      await db.update(workItems).set({ result: 'My own words, ask jane@example.com' }).where(eq(workItems.title, 'Cart'));
    });
    setNow('2026-03-02 18:00');
    await run();
    const input = ai.reportInputs.at(-1)!;
    expect(input).toContain('My own words');
    expect(input).toContain('I worked.');
    expect(input).not.toMatch(/Hidden thing|Secret thing|jane@|User:/);
    expect(entryIds(input)).toHaveLength(1);
  });

  test('markdown has counted numbers, and leaves out an entry hidden later', async () => {
    await logFebruary();
    setNow('2026-03-02 18:00');
    await run();
    const markdown = () => withDb(async (db) => reportMarkdown(db, (await findReport(db, FEBRUARY))!, '2026-03-02'));
    expect(await markdown()).toBe(
      [
        '# February 2026 report',
        'I built things.',
        '1 to 28 February. 1 piece of work: shop 1.',
        '## Highlights',
        '- **Cart**: It works now.',
        '## What I learned',
        'I learned a thing.',
        '## Next month',
        'I should test more.\n',
      ].join('\n\n'),
    );
    const { hash } = await withDb((db) => loadPeriodWork(db, FEBRUARY));
    expect((await find(FEBRUARY))!.sourceHash).toBe(hash);
    await withDb((db) => db.update(workItems).set({ hidden: true }));
    expect(await markdown()).not.toContain('Cart');
    expect((await withDb((db) => loadPeriodWork(db, FEBRUARY))).hash).not.toBe(hash);
  });

  const entry = {
    id: 'real-1', project: 'shop', lastDate: '2026-02-03', title: 'Cart', type: 'Feature', problem: '',
    whatIDid: '', result: 'Loads in 40 ms', tech: [], skills: [], star: false,
  };
  const ask = async (change: object) => {
    ai.onReport = (input) => ({ ...reportReply(input), ...change });
    const input = { period: 'month' as const, name: 'February 2026', isInProgress: false, entries: [entry], summaries: [], newTech: [] };
    return writeReport(ai, input);
  };
  test.each([
    ['an entry that does not exist', { highlights: [{ entry: 'made-up', text: 'x' }] }],
    ['the same entry twice', { highlights: [1, 2].map(() => ({ entry: 'real-1', text: 'x' })) }],
    ['a number that is not in the work', { headline: 'I finished 14 things.' }],
    ['no headline', { headline: ' ' }],
  ])('refuses %s', async (_name, change) => {
    await expect(ask(change)).rejects.toThrow();
  });
  test('accepts a number from an entry', async () => {
    expect(await ask({ headline: 'It loads in 40 ms.' })).toMatchObject({ status: 'ok' });
  });

  test('a very long year is cut to what fits, and only sent entries can be named', async () => {
    const entries = Array.from({ length: 3000 }, (_, i) => ({ ...entry, id: `e${i}`, title: 'Long '.repeat(40), star: i === 5 }));
    ai.onReport = reportReply;
    const input = { period: 'year' as const, name: '2026', isInProgress: false, entries, summaries: [], newTech: [] };
    await writeReport(ai, input);
    const sent = entryIds(ai.reportInputs.at(-1)!);
    expect(sent.length).toBeLessThan(3000);
    expect(sent.slice(0, 2)).toEqual(['e5', 'e2999']);
  });
});
