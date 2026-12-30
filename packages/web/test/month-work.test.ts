import type { DaysReply, WorkItem } from '@evdnt/server/types';
import { expect, test } from 'vitest';
import { kindsOf, monthFacts, projectTabs } from '../src/timeline/month-work';

const shop = { id: 'shop', name: 'shop', color: 0 };
const blog = { id: 'blog', name: 'blog', color: 1 };
const other = { id: 'other', name: 'Other', color: 2 };

const item = (id: string, project = shop, extra: Partial<WorkItem> = {}) =>
  ({ id, project, title: id, type: 'Feature', star: false, fromCommits: false, tech: [], ...extra }) as WorkItem;

const reply = (days: [string, WorkItem[]][], numbers: DaysReply['numbers'], fromCommits: WorkItem[] = []): DaysReply => ({
  month: '2026-12',
  totals: { items: 0, activeDays: 0 },
  strip: [],
  days: days.map(([date, items]) => ({ date, projects: [], items })),
  fromCommits,
  months: [],
  projects: [shop, blog, other],
  numbers,
});

const numbers = (items: number, projects: { id: string; items: number }[], streak = 1, newTech: string[] = []) => ({
  lastMonth: { month: '2026-11', items, projects },
  streak,
  newTech,
});

test('the project tabs: all work, the most entries first, Other last, each against last month', () => {
  const data = reply(
    [
      ['2026-12-03', [item('a', other), item('b', other), item('c', other), item('d', blog)]],
      ['2026-12-02', [item('e'), item('f')]],
    ],
    numbers(8, [{ id: 'shop', items: 2 }, { id: 'blog', items: 6 }]),
    [item('g', blog)],
  );
  expect(projectTabs(data).map((t) => [t.project?.name ?? 'All work', t.count, t.note])).toEqual([
    ['All work', 7, '1 fewer than November'],
    ['blog', 2, '4 fewer than November'],
    ['shop', 2, 'same as November'],
    ['Other', 3, 'new this month'],
  ]);
});

test('the numbers of all work: row of days, change, stars, new tech', () => {
  const data = reply(
    [['2026-12-02', [item('a', shop, { star: true }), item('b')]]],
    numbers(1, [{ id: 'shop', items: 1 }], 4, ['Drizzle', 'Redis']),
  );
  expect(monthFacts(data, '2026-12', { project: undefined, isStarsOnly: false }, new Date('2026-12-22T12:00:00'))).toEqual([
    { big: '4 work days in a row', rest: 'with something logged' },
    { big: '1 more', rest: 'than all of November, with 9 days to go' },
    { big: '1 star story', rest: 'ready for an interview' },
    { big: 'Drizzle and Redis', rest: 'used for the first time' },
  ]);
});

test('the numbers of one project leave out what is not about it, and add the busiest day', () => {
  const data = reply(
    [
      ['2026-12-14', [item('a'), item('b'), item('c', blog)]],
      ['2026-12-10', [item('d')]],
    ],
    numbers(0, [], 9, ['Redis']),
  );
  expect(monthFacts(data, '2026-12', { project: 'shop', isStarsOnly: false }, new Date('2027-01-05T12:00:00'))).toEqual([
    { big: '2 days', rest: 'with work, last on 14 December' },
    { big: 'New this month', rest: '' },
    { big: 'Monday 14 December', rest: 'was the busiest day' },
  ]);
});

test('a young log, where everything is new, gets the busiest day instead of the new tech', () => {
  const data = reply(
    [['2026-12-03', [item('a'), item('b')]], ['2026-12-02', [item('c')]]],
    numbers(0, [], 2, ['A', 'B', 'C', 'D', 'E', 'F']),
  );
  expect(monthFacts(data, '2026-12', { project: undefined, isStarsOnly: false }).at(-1)).toEqual({
    big: 'Thursday 3 December',
    rest: 'was the busiest day',
  });
});

test('kinds keep their place when a filter leaves none of them', () => {
  const data = reply([['2026-12-02', [item('a', shop, { type: 'Bug fix' }), item('b', blog), item('c', blog)]]], null);
  expect(kindsOf(data, { project: 'shop', isStarsOnly: false })).toEqual([
    { name: 'Feature', count: 0 },
    { name: 'Bug fix', count: 1 },
  ]);
});
