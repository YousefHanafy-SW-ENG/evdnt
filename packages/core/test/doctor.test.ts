import { chmodSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { runDaily, runDoctor, type Check } from '../src/index';
import { createHome, fail, mockAi } from './daily-setup';

let home: ReturnType<typeof createHome>;
let ai: ReturnType<typeof mockAi>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-03-10T18:00'));
  home = createHome();
  ai = mockAi();
  home.prompt('a', 'shop', '2026-03-10 10:00', 'work');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  home.remove();
});

const config = (value: unknown) => {
  home.write('.evdnt/config.json', JSON.stringify(value));
  chmodSync(join(home.home, '.evdnt/config.json'), 0o600);
};
const doctor = (options = {}) => runDoctor({ provider: ai, ...options });
const bad = (checks: Check[]) =>
  checks.filter((c) => c.status !== 'ok').map((c) => `${c.status} ${c.name}: ${c.text} ${c.fix ?? ''}`);
const only = async (name: string, options = {}) => {
  const [check] = (await doctor(options)).filter((c) => c.name === name);
  return `${check!.status}: ${check!.text} ${check!.fix ?? ''}`;
};

test('all is well after a run, and no AI call is made', async () => {
  await runDaily({ provider: ai });
  const calls = ai.calls;
  const checks = await doctor();
  expect(bad(checks)).toEqual([]);
  expect([...new Set(checks.map((c) => c.name))]).toEqual([
    'Node.js',
    'Config',
    'Database',
    'Sessions',
    'Kept sessions',
    'AI tools',
    'Git email',
    'Unfinished days',
    'Log',
    'Last run',
  ]);
  expect(ai.calls).toBe(calls);
});

test('changes nothing before the first run', async () => {
  const before = readdirSync(home.home);
  expect(bad(await doctor())).toEqual(['warning Last run: evdnt has not run yet. Run: evdnt']);
  expect(readdirSync(home.home)).toEqual(before);
});

test('an old Node.js', async () => {
  expect(await only('Node.js', { nodeVersion: '22.14.0' })).toMatch(/^problem: .*22\.15.*nodejs\.org/);
  expect(await only('Node.js', { nodeVersion: '23.0.0' })).toMatch(/^ok/);
});

describe('config', () => {
  test('broken: the checks that need it are skipped', async () => {
    home.write('.evdnt/config.json', '{"apiKey": "hush" ');
    const lines = bad(await doctor());
    expect(lines[0]).toMatch(/^problem Config: .*config\.json is not valid JSON\. Fix line 1/);
    expect(lines.slice(1).every((l) => l.startsWith('skipped'))).toBe(true);
    expect(lines.join()).not.toContain('hush');
  });

  test.skipIf(process.platform === 'win32')('readable by others', async () => {
    config({});
    chmodSync(join(home.home, '.evdnt/config.json'), 0o644);
    expect(await only('Config')).toContain('Run: chmod 600 ~/.evdnt/config.json');
  });
});

describe('database', () => {
  test('damaged', async () => {
    home.write('.evdnt/evdnt.db', 'not a database, '.repeat(100));
    expect(await only('Database')).toMatch(/^problem: .* is damaged\. .*mv ~\/\.evdnt\/evdnt\.db /);
  });
});

test('session folders', async () => {
  home.write('.claude-work/projects/p/x.jsonl', '');
  home.write('.codex/sessions/2026/03/10/rollout-1.jsonl', '');
  home.write('.codex-work/sessions/2026/03/10/rollout-2.jsonl', '');
  home.write('.gemini/antigravity-cli/brain/c1/.system_generated/logs/transcript.jsonl', '');
  vi.stubEnv('CLAUDE_CONFIG_DIR', join(home.home, '.claude-work'));
  vi.stubEnv('CODEX_HOME', join(home.home, '.codex-work'));
  config({
    sources: [
      { tool: 'claude_code', label: 'personal', path: '~/.claude' },
      { tool: 'claude_code', label: 'old', path: '~/gone' },
      { tool: 'codex', label: 'codex', path: '~/.codex' },
      { tool: 'antigravity', label: 'agy', path: '~/.gemini/antigravity-cli' },
      { tool: 'gemini_cli', label: 'gemini', path: '~/.gemini' },
    ],
  });
  const checks = await doctor();
  expect(bad(checks).filter((l) => l.includes('Sessions'))).toEqual([
    expect.stringMatching(/^problem Sessions: old: no Claude Code sessions in ~\/gone/),
    expect.stringMatching(/^warning Sessions: gemini: evdnt cannot read gemini_cli yet/),
    expect.stringMatching(/Run: evdnt folder ~\/\.claude-work work$/),
    expect.stringMatching(/Run: evdnt folder ~\/\.codex-work work$/),
  ]);
  expect(checks.filter((c) => c.name === 'Sessions' && c.status === 'ok').map((c) => c.text)).toEqual([
    expect.stringMatching(/^personal: ~\/\.claude, 1 session/),
    expect.stringMatching(/^codex \(Codex CLI, experimental\): ~\/\.codex, 0 sessions/),
    expect.stringMatching(/^agy \(Antigravity, experimental\): ~\/\.gemini\/antigravity-cli, 0 sessions/),
  ]);
});

test('AI tools', async () => {
  const tools = async () =>
    (await doctor()).filter((c) => c.name === 'AI tools').map((c) => `${c.status}: ${c.text} ${c.fix ?? ''}`.trim());
  ai.status = { status: 'not_installed', fix: 'Install it.' };
  expect(await tools()).toEqual([
    'problem: Claude Code: reads its sessions, but cannot write their entries, because it is not installed. Its sessions are saved and wait. Install it.',
    'warning: main AI: Claude Code (the only one installed). It writes reports, and gets the entries of all tools for them. It cannot write now. Fix Claude Code first.',
  ]);
  ai.status = { status: 'not_signed_in', fix: 'Sign in.' };
  expect((await tools())[0]).toBe(
    'problem: Claude Code: reads its sessions, but cannot write their entries, because it is not signed in. Its sessions are saved and wait. Sign in.',
  );
  ai.status = { status: 'ready' };
  expect(await tools()).toEqual([
    'ok: Claude Code: reads its sessions, and writes their entries.',
    expect.stringMatching(/^ok: Codex CLI \(experimental\): no sessions found, and writes their entries\. Report problems at /),
    expect.stringMatching(/^ok: Antigravity \(experimental\): no sessions found, and writes their entries\./),
    'ok: main AI: Claude Code (the only one installed). It writes reports, and gets the entries of all tools for them.',
  ]);
});

test('without any AI tool it says so once', async () => {
  home.remove();
  home = createHome();
  ai.status = { status: 'not_installed', fix: 'Install it.' };
  expect(await only('AI tools')).toBe('problem: no AI tool found, so evdnt saves stats only. Install it.');
});

describe('git email', () => {
  test('missing', async () => {
    home.write('.gitconfig', '[user]\n\tname = Me\n');
    expect(await only('Git email')).toMatch(/^problem: .*git config --global user\.email/);
    config({ emails: ['me@example.com'] });
    expect(await only('Git email')).toMatch(/^ok/);
  });

  test('set in the repo only', async () => {
    home.write('.gitconfig', '');
    home.git('shop', '2026-03-10 09:00', 'init', '-q');
    home.git('shop', '2026-03-10 09:00', 'config', 'user.email', 'me@work.example');
    expect(await only('Git email')).toMatch(/^ok/);
  });

  test('a recent commit with my name and another email', async () => {
    home.git('shop', '2026-03-10 09:00', 'init', '-q');
    const author = '--author=Me <1+me@users.noreply.github.com>';
    home.git('shop', '2026-03-10 09:00', 'commit', '-q', '--allow-empty', '-m', 'x', author);
    expect(bad(await doctor()).join()).toContain('evdnt email 1+me@users.noreply.github.com');
    config({ emails: ['1+me@users.noreply.github.com'] });
    expect(bad(await doctor()).join()).not.toContain('evdnt email');
  });
});

test('unfinished days', async () => {
  ai.onDay = () => fail('timeout', 'Too slow');
  await runDaily({ provider: ai });
  expect(await only('Unfinished days')).toBe(
    'warning: 1 project day without a summary (2026-03-10). Reason: Too slow To try again, run: evdnt',
  );
});

test('a last run more than 20 days ago', async () => {
  await runDaily({ provider: ai });
  vi.setSystemTime(new Date('2026-03-30T18:00'));
  expect(await only('Last run')).toMatch(/^ok: 2026-03-10 \(20 days ago\)/);
  vi.setSystemTime(new Date('2026-03-31T18:00'));
  expect(await only('Last run')).toMatch(/^warning: .*21 days ago.*deletes sessions.*run: evdnt$/);
});

test('does not create the folder of the AI calls', async () => {
  mkdirSync(join(home.home, 'x'));
  await doctor();
  expect(existsSync(join(home.home, '.evdnt'))).toBe(false);
});
