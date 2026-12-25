import { expect, test } from 'vitest';
import { dayTitle, daysInMonth, lastMonths, lastRunText, monthRange, monthTitle, shortDay } from '../src/lib/dates';

const now = new Date(2026, 11, 22, 20, 0);

test('days and months read like in the design', () => {
  expect(dayTitle('2026-12-22')).toBe('Tuesday 22 December');
  expect(shortDay('2026-12-01')).toBe('1 Dec');
  expect(monthTitle('2026-12', now)).toBe('December');
  expect(monthTitle('2025-12', now)).toBe('December 2025');
  expect([daysInMonth('2026-02'), daysInMonth('2028-02')]).toEqual([28, 29]);
});

test('months as a range, and the twelve before one', () => {
  expect(monthRange('2026-12', '2026-12', now)).toBe('December');
  expect(monthRange('2026-01', '2026-12', now)).toBe('January to December');
  expect(monthRange('2025-03', '2025-04', now)).toBe('March to April 2025');
  expect(monthRange('2025-12', '2026-02', now)).toBe('December 2025 to February 2026');
  expect(lastMonths('2026-02', 4)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  expect(lastMonths('2026-12', 12)[0]).toBe('2026-01');
});

test('the last run is today, yesterday or a date', () => {
  const at = (day: number) => new Date(2026, 11, day, 18, 42).toISOString();
  expect(lastRunText(at(22), now)).toBe('today, 18:42');
  expect(lastRunText(at(21), now)).toBe('yesterday, 18:42');
  expect(lastRunText(at(2), now)).toBe('2 December, 18:42');
});
