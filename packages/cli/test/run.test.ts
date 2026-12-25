import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openDatabase, sessions, workItems } from '@evdnt/core';
import { createHome, fail, item, mockAi } from '../../core/test/daily-setup';
import { createProgress } from '../src/progress';
import { dayLines, runEvdnt } from '../src/run';

let home: ReturnType<typeof createHome>;
let out: string[];

beforeEach(() => {
  // A Wednesday in the middle of a month, so that no report is due.
  vi.useFakeTimers({ toFake: ['Date'] });
  home = createHome();
  vi.setSystemTime(new Date(2026, 2, 11, 12));
  // Not the first run.
  home.write('.evdnt/machine', 'test-laptop\n');
  out = [];
  vi.spyOn(console, 'log').mockImplementation((line) => void out.push(line));
  vi.spyOn(console, 'error').mockImplementation((line) => void out.push(line));
  vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  const now = new Date();
  const at = (days: number) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
    return `${date.toLocaleDateString('sv')} 00:00`;
  };
  home.prompt('a', 'shop', at(1), 'first');
  home.prompt('b', 'shop', at(0), 'second');
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  home.remove();
});

test('prints one line per entry, then the totals', async () => {
  const ai = mockAi();
  ai.onDay = (input) => (input.includes('first') ? [item('Cart'), item('Login')] : fail('timeout', 'Too slow'));
  await runEvdnt({}, ai);
  expect(out).toEqual([
    expect.stringMatching(/^\d{4}-\d\d-\d\d {2}shop {2}Feature: Cart$/),
    expect.stringMatching(/Feature: Login$/),
    expect.stringMatching(/unfinished, evdnt will try again next run: Too slow$/),
    expect.stringMatching(/^\nSaved 1 project day, 1 unfinished\. 2 AI calls, \ds\.$/),
  ]);
  ai.onDay = () => [];
  await runEvdnt({}, ai);
  await runEvdnt({}, ai);
  expect(out.at(-1)).toMatch(/^Nothing new since the last run\./);
});

test('Ctrl+C keeps the finished days and nothing of the current one', async () => {
  const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
  const ai = mockAi();
  let counts: number[] = [];
  ai.onDay = async (input) => {
    if (input.includes('first')) return [item('Cart')];
    process.emit('SIGINT');
    const db = await openDatabase();
    counts = [(await db.select().from(sessions)).length, (await db.select().from(workItems)).length];
    db.$client.close();
    return [];
  };
  await runEvdnt({}, ai);
  expect(exit).toHaveBeenCalledWith(130);
  expect(out.join('\n')).toContain('Stopped.');
  expect(counts).toEqual([1, 1]);
});

test('an error is one clear message and exit code 1', async () => {
  home.write('.evdnt/config.json', '{');
  await runEvdnt({}, mockAi());
  expect(out).toEqual([expect.stringContaining('config.json is not valid JSON')]);
  expect(process.exitCode).toBe(1);
});

test('a title cannot control the terminal', () => {
  const items = [{ title: 'A\x1b[2J\nB', type: 'Other', isUpdate: true }];
  expect(dayLines({ type: 'day', date: '2026-03-02', project: 'shop', items })).toEqual([
    '2026-03-02  shop  Other: A [2J B (updated)',
  ]);
});

test('the progress line moves in a terminal', async () => {
  const written: string[] = [];
  const stream = { isTTY: true, columns: 40, write: (text: string) => written.push(text) };
  const progress = createProgress(stream as unknown as NodeJS.WriteStream);
  progress.show('Reading sessions');
  const first = written.length;
  await vi.waitFor(() => expect(written.length).toBeGreaterThan(first + 1));
  progress.show('x'.repeat(100));
  expect(written.at(-1)!.length).toBeLessThan(50);
  progress.stop();
});

test('the dashboard opens after saving, also when the AI fails', async () => {
  const show = vi.fn(async () => {});
  const user = (isInteractive: boolean) => ({ isInteractive: () => isInteractive, waitForEnter: async () => true });
  const ai = mockAi();
  await runEvdnt({ open: false }, ai, user(true), show);
  await runEvdnt({}, ai, user(false), show);
  expect(show).not.toHaveBeenCalled();
  await runEvdnt({}, ai, user(true), show);
  expect(show).toHaveBeenCalledTimes(1);

  ai.onDay = () => fail('usage_limit', 'Limit reached');
  home.prompt('c', 'shop', `${new Date().toLocaleDateString('sv')} 00:00`, 'third');
  await runEvdnt({}, ai, user(true), show);
  expect(out.join('\n')).toContain('Limit reached');
  expect(show).toHaveBeenCalledTimes(2);

  home.write('.evdnt/config.json', '{');
  await runEvdnt({}, ai, user(true), show);
  expect(show).toHaveBeenCalledTimes(2);
});
