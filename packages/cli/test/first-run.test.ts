import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openDatabase, sessions } from '@evdnt/core';
import { createHome, fail, mockAi } from '../../core/test/daily-setup';
import { estimateText, roughTime } from '../src/first-run';
import { providerLine, runEvdnt } from '../src/run';
import { addEmailCommand, doctorCommand } from '../src/setup';

let home: ReturnType<typeof createHome>;
let ai: ReturnType<typeof mockAi>;
let out: string[];
const showDashboard = async () => {};
let asked: number;
let answers: (string | undefined)[];
const user = (isInteractive = true) => ({
  isInteractive: () => isInteractive,
  ask: async () => {
    asked++;
    expect(ai.calls).toBe(0);
    expect(existsSync(join(home.home, '.evdnt/evdnt.db'))).toBe(false);
    return answers.length > 1 ? answers.shift() : answers[0];
  },
});

beforeEach(() => {
  home = createHome();
  ai = mockAi();
  out = [];
  asked = 0;
  answers = [''];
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

test('shows what there is and asks once, then covers the full year', async () => {
  await runEvdnt({}, ai, user(), showDashboard);
  expect(out.slice(0, 3)).toEqual([
    'Found 3 projects, from Claude Code (~/.claude).',
    expect.stringMatching(/^The oldest session is from \d{4}-\d\d-\d\d\.$/),
    'Secrets are removed, then your own mock reads the text and writes the summaries.',
  ]);
  const choices = out.filter((line) => line.startsWith('  '));
  expect(choices).toEqual([
    expect.stringMatching(/^ {2}1 {2}The full year +4 project days, about \d AI calls, about \d minutes$/),
    expect.stringMatching(/^ {2}2 {2}The last 30 days +4 project days, /),
    expect.stringMatching(/^ {2}3 {2}The last 7 days +3 project days, /),
  ]);
  expect(await savedSessions()).toEqual(['a', 'b', 'c', 'd']);
  await runEvdnt({}, ai, user(), showDashboard);
  expect(asked).toBe(1);
});

test('another answer covers less, a wrong one is asked again, and --days 365 does the rest', async () => {
  answers = ['9', '3'];
  await runEvdnt({}, ai, user(), showDashboard);
  expect(asked).toBe(2);
  expect(out).toContain('To add the rest later: evdnt --days 365');
  expect(await savedSessions()).toEqual(['a', 'b', 'c']);
  await runEvdnt({}, ai, user(), showDashboard);
  await runEvdnt({ days: 365 }, ai, user(), showDashboard);
  expect(asked).toBe(2);
  expect(await savedSessions()).toEqual(['a', 'b', 'c', 'd']);
});

test('a first run with --days only waits for Enter', async () => {
  await runEvdnt({ days: 1 }, ai, user(), showDashboard);
  expect(out.filter((line) => line.startsWith('  '))).toEqual([expect.stringMatching(/^ {2}Today +2 project days/)]);
  expect(await savedSessions()).toEqual(['b', 'c']);
  await runEvdnt({}, ai, user(), showDashboard);
  expect(asked).toBe(1);
});

test('a log from before the question gets it once, for the missing days', async () => {
  home.write('.evdnt/machine', 'test-laptop\n');
  await runEvdnt({}, ai, user(false), showDashboard);
  expect(await savedSessions()).toEqual(['a', 'b', 'c']);
  const calls = ai.calls;
  const asks: string[] = [];
  const me = { isInteractive: () => true, ask: async (question: string) => (asks.push(question), '') };
  await runEvdnt({}, ai, me, showDashboard);
  expect(out).toContain('Days that are in your log stay as they are.');
  expect(out.join('\n')).toMatch(/The full year +1 project day,/);
  expect(await savedSessions()).toEqual(['a', 'b', 'c', 'd']);
  expect(ai.calls - calls).toBeLessThanOrEqual(3);
  await runEvdnt({}, ai, me, showDashboard);
  expect(asks).toHaveLength(1);
});

test('the dashboard opens after the newest week, while older days are still written', async () => {
  let daysAtOpening = 0;
  let close = () => {};
  const show = vi.fn((print: (line: string) => void) => {
    daysAtOpening = ai.dayInputs.length;
    print('Dashboard: open');
    return new Promise<void>((resolve) => (close = resolve));
  });
  let isOver = false;
  const run = runEvdnt({}, ai, user(), show).then(() => (isOver = true));
  await vi.waitFor(() => expect(out.at(-1)).toContain('Saved 4 project days'));
  expect(daysAtOpening).toBe(3);
  expect(show).toHaveBeenCalledTimes(1);
  // It stays open until Ctrl+C.
  expect(isOver).toBe(false);
  close();
  await run;
});

test('a dashboard that cannot open does not stop the older days', async () => {
  await runEvdnt({}, ai, user(), () => Promise.reject(new Error('Ports are in use')));
  expect(out).toContain('Ports are in use');
  expect(await savedSessions()).toEqual(['a', 'b', 'c', 'd']);
});

test('stopping saves and sends nothing, and the next run asks again', async () => {
  answers = [undefined];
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
  expect(await savedSessions()).toHaveLength(4);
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
  expect(out.slice(0, 4).join('\n')).toMatch(/No AI found, so evdnt saves only stats[\s\S]*Install it\./);
  expect(out.join('\n')).toContain('only the stats were saved. Install it.');
  expect(await savedSessions()).toEqual(['a', 'b', 'c', 'd']);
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
  expect(out).toEqual([expect.stringContaining('No sessions found in ~/.claude, ~/.codex')]);
  expect(process.exitCode).toBe(1);
});

test('detects and saves Codex CLI and Antigravity folders alongside Claude Code', async () => {
  home.write('.codex/sessions/2026/03/02/rollout-1.jsonl', '');
  home.write('.gemini/antigravity-cli/brain/conv-1/.system_generated/logs/transcript.jsonl', '');
  await runEvdnt({}, ai, user(), showDashboard);
  expect(out[0]).toContain('Claude Code (~/.claude), Codex CLI (~/.codex), Antigravity (~/.gemini/antigravity-cli)');
  expect(out[1]).toContain('Codex CLI and Antigravity support are experimental.');
  expect(out[1]).toContain('github.com/YousefHanafy-SW-ENG/evdnt/issues');
  expect(JSON.parse(readFileSync(join(home.home, '.evdnt/config.json'), 'utf8')).sources).toEqual([
    { tool: 'claude_code', label: 'personal', path: '~/.claude' },
    { tool: 'codex', label: 'personal', path: '~/.codex' },
    { tool: 'antigravity', label: 'cli', path: '~/.gemini/antigravity-cli' },
  ]);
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
  expect(out).toContain(
    'PROBLEM  AI tools: Claude Code: reads its sessions, but cannot write their entries, because it is not signed in. Its sessions are saved and wait. Sign in.',
  );
});

test('a later run names an experimental AI that writes the summaries, and the dashboard gets that same AI', async () => {
  await runEvdnt({}, ai, user(), showDashboard);
  out = [];
  const codex = Object.assign(mockAi(), { name: 'Codex CLI' });
  const shown: string[] = [];
  await runEvdnt({}, codex, user(), async (_print, used) => void shown.push(used.main!.name));
  expect(out[0]).toBe(
    'Summaries are written by Codex CLI. Codex CLI support is experimental. Report problems at https://github.com/YousefHanafy-SW-ENG/evdnt/issues',
  );
  expect(shown).toEqual(['Codex CLI']);
});

test('providerLine stays quiet for Claude Code', () => {
  expect(providerLine({ ...mockAi(), name: 'Claude Code' })).toBeUndefined();
  expect(providerLine({ ...mockAi(), name: 'Antigravity' })).toContain('Antigravity support is experimental.');
});

test('estimateText', () => {
  const text = (projectDays: number, months: number, aiCalls: number) =>
    estimateText({ projects: 1, projectDays, months, aiCalls });
  expect(text(0, 0, 0)).toBe('nothing to add');
  expect(text(0, 13, 16)).toBe('13 months from commits, about 16 AI calls, about 4 minutes');
  expect(text(1, 1, 3)).toBe('1 project day, 1 month from commits, about 3 AI calls, about a minute');
});

test('roughTime', () => {
  expect([0, 4, 6, 40, 300, 555].map(roughTime)).toEqual([
    'about a minute',
    'about a minute',
    'about 2 minutes',
    'about 9 minutes',
    'about 1 hour 10 minutes',
    'about 2 hours',
  ]);
});
