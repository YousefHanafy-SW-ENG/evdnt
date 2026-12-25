import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { days, openDatabase, projects, workItems } from '@evdnt/core';
import { createHome, fail, mockAi, reportReply } from '../../core/test/daily-setup';
import { reportCommand } from '../src/report';

let home: ReturnType<typeof createHome>;
let ai: ReturnType<typeof mockAi>;
let printed: string;
let notes: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  home = createHome();
  vi.setSystemTime(new Date(2026, 11, 25, 12));
  ai = mockAi();
  printed = notes = '';
  vi.spyOn(process.stdout, 'write').mockImplementation((text) => Boolean((printed += text)));
  vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  vi.spyOn(console, 'error').mockImplementation((line) => void (notes += `${line}\n`));
  const db = await openDatabase();
  const [project] = await db.insert(projects).values({ name: 'shop', repoKey: 'shop' }).returning();
  for (const date of ['2026-11-20', '2026-12-22']) {
    const [day] = await db.insert(days).values({ date, projectId: project!.id }).returning();
    const row = { projectId: project!.id, dayId: day!.id, type: 'Feature', firstDate: date, lastDate: date };
    await db.insert(workItems).values({ ...row, title: `Work of ${date}` });
  }
  db.$client.close();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  home.remove();
});

test('writes the current report once, and prints only markdown', async () => {
  await reportCommand('month', undefined, ai);
  expect(printed).toMatch(/^# December 2026 report\n\nI built things\.\n\n1 to 22 December, still in progress\. 1 piece/);
  expect(notes).toContain('1 AI call');
  const first = printed;
  printed = '';
  await reportCommand('month', undefined, ai);
  expect(printed).toBe(first);
  expect(ai.calls).toBe(1);
});

test('takes a date for an older one', async () => {
  await reportCommand('month', '2026-11-30', ai);
  expect(printed).toMatch(/^# November 2026 report/);
  expect(printed).not.toContain('in progress');
});

test.each([
  ['2026-02-30', 'Write the date as in 2026-12-31.'],
  ['2026-10-01', 'There are no entries for October 2026'],
  [undefined, 'Too slow'],
])('explains a problem with %s', async (date, message) => {
  ai.onReport = () => fail('timeout', 'Too slow');
  await reportCommand('month', date, ai);
  expect(notes).toContain(message);
  expect(printed).toBe('');
  expect(process.exitCode).toBe(1);
  ai.onReport = reportReply;
});
