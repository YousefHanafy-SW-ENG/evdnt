import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  commits,
  days,
  isAddingOlderWork,
  meta,
  openDatabase,
  previewHistory,
  runDaily,
  runDoctor,
  sessions,
  workItems,
  type DailyEvent,
  type Database,
} from '../src/index';
import { commitItem, commitNumbers, createHome, fail, item, mockAi } from './daily-setup';

let home: ReturnType<typeof createHome>;
let ai: ReturnType<typeof mockAi>;
let events: DailyEvent[];

const setNow = (at: string) => vi.setSystemTime(new Date(at.replace(' ', 'T')));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  home = createHome();
  ai = mockAi();
  ai.onDay = (input) => [item(/work on (\S+)/.exec(input)?.[1] ?? 'other')];
  // A Tuesday.
  setNow('2026-03-10 18:00');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  home.remove();
});

async function run(options: { days?: number; history?: number; onEvent?: (e: DailyEvent) => void } = {}) {
  events = [];
  return runDaily({
    provider: ai,
    ...options,
    onEvent: (e) => {
      events.push(e);
      options.onEvent?.(e);
    },
  });
}
async function withDb<T>(use: (db: Database) => Promise<T>): Promise<T> {
  const db = await openDatabase();
  try {
    return await use(db);
  } finally {
    db.$client.close();
  }
}
const items = () => withDb((db) => db.select().from(workItems).orderBy(workItems.firstDate));
const dates = async () => (await withDb((db) => db.select().from(days).orderBy(days.date))).map((d) => d.date);
const metaValue = async (start: string) =>
  (await withDb((db) => db.select().from(meta))).find(({ key }) => key.startsWith(start))?.value;
const history = async () => JSON.parse((await metaValue('history:'))!) as object;
const written = () => events.flatMap((e) => (e.type === 'day' && !e.unfinished ? [e.date] : e.type === 'month' && !e.unfinished ? [e.month] : []));
const work = (...list: string[]) =>
  list.forEach((date) => home.prompt(`s-${date}`, 'shop', `${date} 10:00`, `work on ${date}`));
const commit = (date: string, message: string, author = 'Me <me@example.com>') => {
  if (!existsSync(join(home.home, 'shop/.git'))) home.git('shop', `${date} 10:00`, 'init', '-q');
  home.git('shop', `${date} 10:00`, 'commit', '-q', '--allow-empty', '-m', message, `--author=${author}`);
};

test('a full year of sessions: newest week first, then back in time, once', async () => {
  const older = ['2025-03-11', '2025-06-01', '2025-09-15', '2026-01-20', '2026-03-02', '2026-03-03'];
  work('2025-03-10', ...older, '2026-03-04', '2026-03-09');
  const preview = await previewHistory();
  expect(preview.oldestSession).toBe('2025-03-11');
  expect(existsSync(join(home.home, '.evdnt'))).toBe(false);

  const before = ai.calls;
  let readyAfter: string[] = [];
  const result = await run({ history: 365, onEvent: (e) => e.type === 'ready' && (readyAfter = written()) });
  expect(readyAfter).toEqual(['2026-03-04', '2026-03-09']);
  expect(written()).toEqual(['2026-03-04', '2026-03-09', ...older.toReversed()]);
  expect(result).toMatchObject({ finished: 8, unfinished: 0, months: 0, waiting: 0 });
  // Full entries, as on any other day.
  expect((await items()).every((i) => i.interviewStory && i.interviewQuestion && !i.fromCommits)).toBe(true);
  expect(await history()).toEqual({ from: '2025-03-11', to: '2026-03-03', isDone: true });
  expect(preview.estimate(365)).toMatchObject({ projects: 1, projectDays: 8, months: 0, aiCalls: ai.calls - before });
  expect(preview.estimate(30).projectDays).toBe(4);
  expect(preview.estimate(7).projectDays).toBe(2);

  // From now on only what is new, also when older sessions appear.
  work('2025-12-01', '2026-03-10');
  await run();
  expect(written()).toEqual(['2026-03-10']);
  await run({ days: 365 });
  expect(written()).toEqual(['2025-12-01']);
});

describe('30 days of sessions with older commits', () => {
  beforeEach(() => {
    commit('2025-02-01', 'Too old');
    commit('2025-11-03', 'Add the cart');
    commit('2025-11-20', 'Fix the cart\n\nTotals were wrong for ann@example.com');
    commit('2025-12-05', 'Work of a colleague', 'Bob <bob@example.com>');
    commit('2026-01-15', 'Add search');
    commit('2026-02-10', 'Before the first session');
    commit('2026-02-20', 'On a day with a session');
    work('2026-02-20', '2026-03-09');
  });

  test('one call per month with my commits, marked, and without a story', async () => {
    ai.onCommits = (input) =>
      input.includes('Add the cart') ? [commitItem('Cart', commitNumbers(input))] : [commitItem('Later work', [1])];
    const { estimate } = await previewHistory();
    const before = ai.calls;
    const result = await run({ history: 365 });
    expect(written()).toEqual(['2026-03-09', '2026-02-20', '2026-02', '2026-01', '2025-11']);
    expect(result).toMatchObject({ finished: 2, months: 3, waiting: 0 });
    expect(estimate(365)).toMatchObject({ projectDays: 2, months: 3, aiCalls: ai.calls - before });

    const [cart, ...others] = await items();
    expect(cart).toMatchObject({
      title: 'Cart',
      firstDate: '2025-11-03',
      lastDate: '2025-11-20',
      fromCommits: true,
      interviewStory: '',
      interviewQuestion: '',
      problem: '',
      result: '',
    });
    expect(others.map((i) => i.fromCommits)).toEqual([true, true, false, false]);
    const inputs = ai.commitInputs.join('\n');
    expect(inputs).not.toMatch(/colleague|Too old|On a day with a session|ann@example/);
    // The month of the first sessions knows what these told already.
    expect(ai.commitInputs[0]).toMatch(/<already_logged>\n2026-02-20/);
    expect(await history()).toMatchObject({ isDone: true });

    const calls = ai.calls;
    await run();
    await run({ days: 365 });
    expect(ai.calls).toBe(calls);
    expect(await items()).toHaveLength(5);
  });

  test('also from a repo that evdnt only knows from an earlier run', async () => {
    await run();
    for (const date of ['2026-02-20', '2026-03-09']) rmSync(join(home.home, home.transcript(`s-${date}`)));
    expect((await previewHistory()).estimate(365)).toMatchObject({ projectDays: 0, months: 3 });
    await run({ history: 365 });
    expect(written()).toEqual(['2026-02', '2026-01', '2025-11']);
  });

  test('later work never continues an entry from commits', async () => {
    ai.onCommits = (input) => [commitItem('From commits', commitNumbers(input))];
    await run({ history: 365 });
    setNow('2026-03-11 18:00');
    work('2026-03-11');
    await run();
    expect(ai.mergeInputs.at(-1)).not.toContain('From commits');
  });

  test('a month that failed is tried again, and nothing else is', async () => {
    ai.onCommits = (input) => (input.includes('Add search') ? fail('timeout', 'Too slow') : []);
    expect(await run({ history: 365 })).toMatchObject({ months: 2, waiting: 1 });
    expect(await history()).toMatchObject({ isDone: false });
    ai.onCommits = () => [];
    await run();
    expect(written()).toEqual(['2026-01']);
    expect(await history()).toMatchObject({ isDone: true });
    expect(await withDb((db) => db.select().from(commits))).toHaveLength(5);
  });
});

describe('stopping halfway', () => {
  const older = ['2025-10-01', '2026-01-10', '2026-02-11', '2026-02-12'];

  test('a usage limit loses nothing, and new days come before old ones', async () => {
    commit('2025-08-08', 'Old work');
    work(...older, '2026-03-09');
    ai.onDay = (input) =>
      input.includes('2026-02-11') ? fail('usage_limit', 'Limit reached') : [item(/work on (\S+)/.exec(input)![1]!)];
    const result = await run({ history: 365 });
    expect(written()).toEqual(['2026-03-09', '2026-02-12']);
    expect(result).toMatchObject({ finished: 2, unfinished: 1, waiting: 3, aiProblem: 'usage_limit' });
    expect(ai.commitInputs).toEqual([]);

    // Claude Code deletes the old sessions in the meantime.
    for (const date of older) rmSync(join(home.home, home.transcript(`s-${date}`)));
    setNow('2026-03-12 18:00');
    work('2026-03-11', '2026-03-12');
    ai.onDay = (input) => [item(/work on (\S+)/.exec(input)![1]!)];
    await run();
    expect(written()).toEqual(['2026-03-11', '2026-03-12', '2026-02-11', '2026-01-10', '2025-10-01', '2025-08']);
    expect(await history()).toMatchObject({ isDone: true });
    expect((await items()).map((i) => i.title)).toEqual([
      'Old work', ...older, '2026-03-09', '2026-03-11', '2026-03-12',
    ]);
  });

  test('--days saves the new work of a saved day, also after a usage limit', async () => {
    work('2026-03-02', '2026-03-09');
    await run({ history: 365 });
    home.prompt('extra', 'shop', '2026-03-02 15:00', 'work on more');
    home.prompt('today', 'shop', '2026-03-10 15:00', 'work on today');
    ai.onDay = () => fail('usage_limit', 'Limit reached');
    await run({ days: 365 });
    rmSync(join(home.home, home.transcript('extra')));
    ai.onDay = () => [item('Again')];
    await run();
    expect(ai.dayInputs.at(-1)).toContain('work on more');
  });

  test('Ctrl+C keeps every session, and the next run goes on without the finished days', async () => {
    work(...older, '2026-03-09');
    // As when the process ends: nothing after this happens.
    let reached = () => {};
    const isReached = new Promise<void>((resolve) => (reached = resolve));
    const working = ai.onDay;
    ai.onDay = (input) => {
      if (!input.includes('2026-02-11')) return working(input);
      reached();
      return new Promise(() => {});
    };
    const lock = vi.fn();
    void run({ history: 365 }).finally(lock);
    await isReached;
    expect(await withDb((db) => db.select().from(sessions))).toHaveLength(5);
    expect(await metaValue('last_run_at:')).toBeDefined();
    expect(await history()).toMatchObject({ isDone: false });
    expect(await items()).toHaveLength(2);
    expect(lock).not.toHaveBeenCalled();

    // The lock of the first run is still held by this process, so go on in a copy of the folder.
    const { cpSync } = await import('node:fs');
    cpSync(join(home.home, '.evdnt'), join(home.home, 'copy'), {
      recursive: true,
      filter: (path) => !path.includes('run.lock'),
    });
    vi.stubEnv('EVDNT_HOME', join(home.home, 'copy'));
    ai.onDay = working;
    await run();
    expect(written()).toEqual(['2026-02-11', '2026-01-10', '2025-10-01']);
    expect(await items()).toHaveLength(5);
  });
});

describe('a log that exists already', () => {
  test('saved days are not written again, and touched entries stay exactly as they are', async () => {
    work('2026-03-05', '2026-03-09');
    await run();
    const set = (title: string, change: Partial<typeof workItems.$inferInsert>) =>
      withDb((db) => db.update(workItems).set(change).where(eq(workItems.title, title)));
    await set('2026-03-05', { star: true });
    await set('2026-03-09', { problem: 'Mine', editedFields: ['problem'] });
    const before = await items();
    // New work on a saved day, and on days before the log starts.
    home.prompt('extra', 'shop', '2026-03-05 15:00', 'work on more');
    work('2026-03-02', '2026-03-03');
    ai.onMerge = () => [{ existing: 1, new: [1], combined: item('Both days') }];
    await run({ history: 365 });
    expect(written()).toEqual(['2026-03-03', '2026-03-02']);
    const after = await items();
    expect(after.filter((i) => before.some((b) => b.id === i.id))).toEqual(before);
    // The two old days are one piece of work.
    expect(after[0]).toMatchObject({ title: 'Both days', firstDate: '2026-03-02', lastDate: '2026-03-03' });
    expect(after).toHaveLength(3);
  });

  test('an entry that is starred while the AI writes stays as it is', async () => {
    work('2026-03-02', '2026-03-09');
    await run();
    ai.onMerge = () => [{ existing: 1, new: [1], combined: item('Both days') }];
    const db = await openDatabase();
    const provider = {
      ...ai,
      check: ai.check,
      summarize: async (...args: Parameters<typeof ai.summarize>) => {
        const reply = await ai.summarize(...args);
        if (ai.mergeInputs.length > 0) await db.update(workItems).set({ star: true });
        return reply;
      },
    } as unknown as typeof ai;
    await runDaily({ provider, history: 365 });
    db.$client.close();
    expect(ai.mergeInputs).toHaveLength(1);
    expect((await items()).map((i) => i.title)).toEqual(['2026-03-02', '2026-03-09']);
  });
});

test('while older days are written, the dashboard can see it', async () => {
  work('2026-01-20', '2026-03-09');
  const seen: [string, boolean][] = [];
  const isAdding = () => withDb(isAddingOlderWork);
  ai.onDay = async (input) => {
    seen.push([/work on (\S+)/.exec(input)![1]!, await isAdding()]);
    return [item('Work')];
  };
  await run({ history: 365 });
  expect(seen).toEqual([['2026-03-09', false], ['2026-01-20', true]]);
  expect(await isAdding()).toBe(false);
  expect(await metaValue('older_work:')).toBeUndefined();
});

test('work that goes on for days becomes one entry when evdnt goes back in time', async () => {
  work('2026-02-20', '2026-02-21', '2026-03-02', '2026-03-09');
  ai.onMerge = (input) => {
    expect(input).toMatch(/"first_day"/);
    return [{ existing: 1, new: [1], combined: item('Long work') }];
  };
  await run({ history: 365 });
  const [only, ...rest] = await items();
  expect(rest).toEqual([]);
  expect(only).toMatchObject({ title: 'Long work', firstDate: '2026-02-20', lastDate: '2026-03-09' });
  expect(await dates()).toHaveLength(4);

  // More work on the last day still finds it.
  home.prompt('more', 'shop', '2026-03-10 09:00', 'work on more');
  await run();
  expect(await items()).toMatchObject([{ firstDate: '2026-02-20', lastDate: '2026-03-10' }]);
});

test('without recent work the dashboard waits for a week of older days', async () => {
  work('2025-10-01', '2025-11-10', '2025-11-14');
  let readyAfter: string[] = [];
  await run({ history: 365, onEvent: (e) => e.type === 'ready' && (readyAfter = written()) });
  expect(readyAfter).toEqual(['2025-11-14', '2025-11-10']);
});

test('doctor says how far the log goes back, and how long Claude Code keeps sessions', async () => {
  const lines = async () =>
    (await runDoctor({ provider: ai })).filter((c) => ['Kept sessions', 'Log'].includes(c.name)).map((c) => c.text);
  work('2025-10-01', '2026-03-09');
  home.write('.claude/settings.json', '{"theme":"dark"}');
  await run({ history: 7 });
  expect(await lines()).toEqual([
    'personal: Claude Code keeps sessions for 30 days, which is its default. To keep them longer, you can set "cleanupPeriodDays" in ~/.claude/settings.json. evdnt never changes it.',
    'goes back to 2026-03-09. Everything since 2026-03-04 was looked at.',
  ]);
  home.write('.claude/settings.json', '{"cleanupPeriodDays":400}');
  await run({ days: 365 });
  expect(await lines()).toEqual([
    'personal: Claude Code keeps sessions for 400 days',
    'goes back to 2025-10-01. Everything since 2025-03-11 was looked at.',
  ]);
});
