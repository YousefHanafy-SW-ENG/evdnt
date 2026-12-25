import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openDatabase, sessions } from '@evdnt/core';
import { createHome, fail, mockAi } from '../../core/test/daily-setup';
import { estimate } from '../src/first-run';
import { runEvdnt } from '../src/run';
import { addEmailCommand, doctorCommand } from '../src/setup';

let home: ReturnType<typeof createHome>;
let ai: ReturnType<typeof mockAi>;
let out: string[];
const showDashboard = async () => {};
let asked: number;
let answer: boolean;
const user = (isInteractive = true) => ({
  isInteractive: () => isInteractive,
  waitForEnter: async () => {
    asked++;
    expect(ai.calls).toBe(0);
    expect(existsSync(join(home.home, '.evdnt/evdnt.db'))).toBe(false);
    return answer;
  },
});

beforeEach(() => {
  home = createHome();
  ai = mockAi();
  out = [];
  asked = 0;
  answer = true;
  vi.spyOn(console, 'log').mockImplementation((line) => void out.push(line));
  vi.spyOn(console, 'error').mockImplementation((line) => void out.push(line));
  vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  const now = new Date();
  const at = (days: number) =>
    `${new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).toLocaleDateString('sv')} 00:00`;
  home.prompt('a', 'shop', at(1), 'first');
  home.prompt('b', 'shop', at(0), 'second');
  home.prompt('c', 'blog', at(0), 'third');
  home.prompt('d', 'old', at(9), 'too old');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  home.remove();
});

const savedSessions = async () => {
  const db = await openDatabase();
  try {
    return (await db.select().from(sessions)).map((s) => s.externalId).sort();
  } finally {
    db.$client.close();
  }
};

test('asks once, then covers the last 7 days', async () => {
  await runEvdnt({}, ai, user(), showDashboard);
  expect(out.slice(0, 3)).toEqual([
    'Found 2 projects from the last 7 days, from Claude Code (~/.claude).',
    'Secrets are removed, then your own mock reads the text and writes the summaries.',
    'This takes about 2 minutes.',
  ]);
  expect(await savedSessions()).toEqual(['a', 'b', 'c']);
  await runEvdnt({}, ai, user(), showDashboard);
  expect(asked).toBe(1);
});

test('stopping saves and sends nothing, and the next run asks again', async () => {
  answer = false;
  await runEvdnt({}, ai, user(), showDashboard);
  expect(process.exitCode).toBe(130);
  expect(out.at(-1)).toContain('Nothing was saved or sent');
  expect(existsSync(join(home.home, '.evdnt'))).toBe(false);
  expect(ai.calls).toBe(0);
  await runEvdnt({}, ai, user(), showDashboard);
  expect(asked).toBe(2);
});

test('without a terminal it stops, unless --yes', async () => {
  await runEvdnt({}, ai, user(false), showDashboard);
  expect(process.exitCode).toBe(1);
  expect(out.at(-1)).toContain('evdnt --yes');
  expect(existsSync(join(home.home, '.evdnt'))).toBe(false);
  await runEvdnt({ yes: true }, ai, user(false), showDashboard);
  expect(asked).toBe(0);
  expect(await savedSessions()).toHaveLength(3);
});

test('saves CLAUDE_CONFIG_DIR as a folder', async () => {
  home.write('.claude-work/projects/p/x.jsonl', '');
  vi.stubEnv('CLAUDE_CONFIG_DIR', join(home.home, '.claude-work'));
  await runEvdnt({}, ai, user(), showDashboard);
  expect(out[0]).toContain('(~/.claude, ~/.claude-work)');
  expect(JSON.parse(readFileSync(join(home.home, '.evdnt/config.json'), 'utf8')).sources).toEqual([
    { tool: 'claude_code', label: 'personal', path: '~/.claude' },
    { tool: 'claude_code', label: 'work', path: '~/.claude-work' },
  ]);
});

test('without an AI only stats are saved, and it says how to add one', async () => {
  ai.status = { status: 'not_installed', fix: 'Install it.' };
  ai.onDay = () => ({ ...fail('timeout', 'Not installed.'), cause: 'not_installed' }) as never;
  await runEvdnt({}, ai, user(), showDashboard);
  expect(out.slice(0, 3).join('\n')).toMatch(/No AI found, so evdnt saves only stats[\s\S]*Install it\./);
  expect(out.join('\n')).toContain('only the stats were saved. Install it.');
  expect(await savedSessions()).toEqual(['a', 'b', 'c']);
});

test('evdnt email or doctor before the first run does not replace the question', async () => {
  await addEmailCommand('me@work.example');
  await doctorCommand(ai);
  await runEvdnt({}, ai, user(), showDashboard);
  expect(asked).toBe(1);
});

test('no session folder is a clear message', async () => {
  vi.stubEnv('HOME', join(home.home, 'empty'));
  await runEvdnt({}, ai, user(), showDashboard);
  expect(out).toEqual([expect.stringContaining('No Claude Code sessions found in ~/.claude.')]);
  expect(process.exitCode).toBe(1);
});

test('a run names an unlisted email with my name in one line', async () => {
  home.write('.evdnt/machine', 'test-laptop\n');
  const at = `${new Date().toLocaleDateString('sv')} 00:00`;
  home.git('shop', at, 'init', '-q');
  for (const author of ['Me <1+me@users.noreply.github.com>', 'Bob <bob@example.com>', 'Me <$(rm)@x.example>']) {
    home.git('shop', at, 'commit', '-q', '--allow-empty', '-m', 'x', `--author=${author}`);
  }
  await runEvdnt({}, ai, user(), showDashboard);
  const lines = out.filter((line) => line.includes('evdnt email'));
  expect(lines).toEqual([expect.stringMatching(/run: evdnt email 1\+me@users\.noreply\.github\.com$/)]);
});

test('doctor exits with 1 only for a problem', async () => {
  await doctorCommand(ai);
  expect(process.exitCode).toBeUndefined();
  ai.status = { status: 'not_signed_in', fix: 'Sign in.' };
  await doctorCommand(ai);
  expect(process.exitCode).toBe(1);
  expect(out).toContain('PROBLEM  AI: mock is not signed in. Sign in.');
});

test('estimate', () => {
  expect([0, 2, 3, 20].map(estimate)).toEqual([
    'about a minute',
    'about a minute',
    'about 2 minutes',
    'about 9 minutes',
  ]);
});
