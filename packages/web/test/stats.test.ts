import { expect, test } from 'vitest';
import { busiestText } from '../src/stats/daily-grid';
import { buildGrid } from '../src/stats/daily-grid-data';

test('the grid has whole weeks from Sunday, and stops today', () => {
  const { weeks, months } = buildGrid([{ date: '2026-10-04', items: 1 }, { date: '2026-12-22', items: 3 }], '2026-12-22');
  expect(weeks).toHaveLength(12);
  expect(weeks[0]![0]).toEqual({ date: '2026-10-04', items: 1, level: 1 });
  expect(weeks.at(-1)!.map((day) => day.date)).toEqual(['2026-12-20', '2026-12-21', '2026-12-22']);
  expect(weeks.at(-1)!.at(-1)!.level).toBe(3);
  expect(months).toEqual([{ week: 0, name: 'October' }, { week: 4, name: 'November' }, { week: 8, name: 'December' }]);
});

test('a new log still gets 12 weeks, and a long one stops after a year', () => {
  expect(buildGrid([{ date: '2026-12-21', items: 1 }], '2026-12-22').weeks).toHaveLength(12);
  expect(buildGrid([{ date: '2020-01-01', items: 1 }], '2026-12-22').weeks).toHaveLength(53);
  expect(buildGrid([{ date: '2026-10-03', items: 1 }], '2026-12-22').weeks).toHaveLength(13);
});

test('busy days share the shades between them', () => {
  const days = [1, 6, 12].map((items, i) => ({ date: `2026-12-0${i + 1}`, items }));
  const cells = buildGrid(days, '2026-12-05').weeks.flat().filter((day) => day.items > 0);
  expect(cells.map((day) => day.level)).toEqual([1, 2, 3]);
});

test('the busiest weekday is only named when there is one', () => {
  expect(busiestText([])).toBe('Your busiest weekday shows up after two weeks of work');
  expect(busiestText([0])).toBe('You log the most on Sundays');
  expect(busiestText([0, 3])).toBe('You log the most on Sundays and Wednesdays');
  expect(busiestText([0, 1, 2])).toBe('No weekday stands out');
});
